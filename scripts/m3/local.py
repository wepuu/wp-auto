"""Run only on a local Docker engine with the two pinned images already present."""
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

root = Path(__file__).resolve().parent
name = 'wpauto-m3-' + secrets.token_hex(6)
env = dict(os.environ, MARIADB_RANDOM_ROOT_PASSWORD='1', MARIADB_USER='m3',
           MARIADB_DATABASE='wordpress', MARIADB_PASSWORD=secrets.token_urlsafe(32))
env['WORDPRESS_DB_PASSWORD'] = env['MARIADB_PASSWORD']
cleanup = []


def docker(stage, *args, data=None):
    result = subprocess.run(['docker', *args], input=data, capture_output=True, env=env)
    if result.returncode:
        sys.exit(stage + '_failed')
    return result.stdout


try:
    docker('network', 'network', 'create', '--internal', '--subnet', '10.253.103.0/24', name)
    cleanup.append(['network', 'rm', name])
    config = "define('WP_AUTO_CONNECTOR_M3_CLIENT','wpauto-chatgpt-publish-demo');" if len(sys.argv)==2 else ''
    for role, args in [
        ('db', ['-e', 'MARIADB_RANDOM_ROOT_PASSWORD', '-e', 'MARIADB_DATABASE',
                '-e', 'MARIADB_USER', '-e', 'MARIADB_PASSWORD', 'mariadb:11.8.5']),
        ('wp', ['-e', 'WORDPRESS_DB_HOST=db', '-e', 'WORDPRESS_DB_USER=m3',
                '-e', 'WORDPRESS_DB_PASSWORD', '-e', 'WORDPRESS_DB_NAME=wordpress',
                '-e', "WORDPRESS_CONFIG_EXTRA=define('WP_ENVIRONMENT_TYPE','local');"
                      "define('WP_HOME','http://127.0.0.1');define('WP_SITEURL',WP_HOME);"
                      "define('WP_HTTP_BLOCK_EXTERNAL',true);define('DISABLE_WP_CRON',true);" + config,
                'wordpress:6.9.4-php8.3-apache'])]:
        container = name + '-' + role
        docker(role, 'run', '--pull=never', '--log-driver=none', '-d', '--name', container,
               '--network', name, '--network-alias', role, *args)
        cleanup.append(['rm', '-fv', container])
    docker('ready', 'exec', name + '-db', 'sh', '-c',
           'for i in $(seq 1 90); do healthcheck.sh --connect --innodb_initialized && exit 0; sleep 1; done; exit 1')
    docker('core', 'exec', container, 'sh', '-c',
           'for i in $(seq 1 60); do test -s wp-config.php && exit 0; sleep 1; done; exit 1')
    if len(sys.argv) == 2:
        plugin = Path(sys.argv[1]).resolve(strict=True)
        package = plugin / 'build/p3a7-pairing-scope/wepuu-auto-connector'
        dest = container + ':/var/www/html/wp-content/plugins/wepuu-auto-connector'
        docker('package', 'cp', str(package), dest)
        for path in ['src', 'wepuu-auto-connector.php']:
            docker('overlay', 'cp', str(plugin / path), dest + '/')
        docker('resource', 'exec', container, 'mkdir', '-p', 'wp-content/mu-plugins')
        docker('fixture', 'exec', '-i', container, 'sh', '-c',
               'cat > wp-content/mu-plugins/m3-test.php',
               data=b"<?php add_filter('rest_url',fn($url)=>set_url_scheme($url,'https'));")
        source = (root.parent / 'm2/setup.php').read_text().replace('m2.test','127.0.0.1')
        source = source.replace(",'seo-by-rank-math/rank-math.php'",'')
        setup = docker('setup', 'exec', '-i', '-u', 'www-data', container, 'php', data=source.encode())
        if b'M2 passed' not in setup:
            sys.exit('activation_failed')
        out = docker('publish', 'exec', '-i', '-u', 'www-data', container, 'php',
                     data=(root / 'publish.php').read_bytes())
    else:
        for source, target in [(root / 'fixture.php', 'm3-demo.php'),
                               (root.parent / 'm1-site-confirmation' / 'policy.php', 'm1-policy.php')]:
            docker('copy', 'cp', str(source), container + ':/var/www/html/' + target)
            docker('lint', 'exec', container, 'php', '-l', target)
        out = docker('probe', 'exec', '-i', '-u', 'www-data', container, 'php',
                     data=(root / 'probe.php').read_bytes())
    for stage in re.findall(rb'^M3 ([a-z0-9_]{1,64})$', out, re.M):
        print(stage.decode())
    if not out.endswith(b'M3 passed\n'):
        sys.exit('not_confirmed')
finally:
    errors = [args[0] for args in reversed(cleanup)
              if subprocess.run(['docker', *args], capture_output=True).returncode]
    print('cleanup_failures', len(errors))
    if errors:
        sys.exit('cleanup_incomplete')
