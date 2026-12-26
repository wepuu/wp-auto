"""Run only on a local Docker engine with the two pinned images already present."""
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys

root = Path(__file__).resolve().parent
name = 'wpauto-m3-' + secrets.token_hex(6)
env = dict(os.environ, POSTGRES_PASSWORD=secrets.token_hex(24), MARIADB_RANDOM_ROOT_PASSWORD='1', MARIADB_USER='m3',
           MARIADB_DATABASE='wordpress', MARIADB_PASSWORD=secrets.token_urlsafe(32))
env['WORDPRESS_DB_PASSWORD'] = env['MARIADB_PASSWORD']
env['WEPUU_TEST_DATABASE_URL'] = 'postgres://postgres:' + env['POSTGRES_PASSWORD'] + '@127.0.0.1:5432/postgres'
cleanup = []


def docker(stage, *args, data=None):
    result = subprocess.run(['docker', *args], input=data, capture_output=True, env=env)
    if stage == 'joint':
        for match in re.findall(rb'owner_response_[a-z_]+[0-9]+|owner_refresh_invalid_grant|token_refresh_invalid_grant|unexpected_grant_status|mcp_http_[0-9]+|fixture_setup|intent_binding|mcp_result|ERR_[A-Z_]+|[a-z0-9-]+[.]ts:[0-9]+:[0-9]+|error TS[0-9]+', result.stdout + result.stderr):
            print(match.decode())
    if result.returncode:
        sys.exit(stage + '_failed')
    return result.stdout


joint = os.environ.get('M3_LOOPBACK_FIXTURE') == '1'
pure = os.environ.get('M3_MCP_401_ONLY') == '1'
if pure and (joint or len(sys.argv) != 2 or os.environ.get('M3_PAIR_CHECK')):
    sys.exit('incompatible_401_fixture')

try:
    docker('network', 'network', 'create', '--internal', '--subnet', '10.253.103.0/24', name)
    cleanup.append(['network', 'rm', name])
    for role, args in [
        ('db', ['-e', 'MARIADB_RANDOM_ROOT_PASSWORD', '-e', 'MARIADB_DATABASE',
                '-e', 'MARIADB_USER', '-e', 'MARIADB_PASSWORD', 'mariadb:11.8.5']),
        ('wp', ['-e', 'WORDPRESS_DB_HOST=db', '-e', 'WORDPRESS_DB_USER=m3',
                '-e', 'WORDPRESS_DB_PASSWORD', '-e', 'WORDPRESS_DB_NAME=wordpress',
                '-e', "WORDPRESS_CONFIG_EXTRA=define('WP_ENVIRONMENT_TYPE','local');"
                      "define('WP_HOME','http://127.0.0.1');define('WP_SITEURL',WP_HOME);"
                      "define('WP_HTTP_BLOCK_EXTERNAL',true);define('DISABLE_WP_CRON',true);",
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
               data=(b"<?php add_filter('rest_url',fn($url)=>str_replace('http://127.0.0.1','https://a.tenant-p3d.example.test',$url));"
                     if joint else (root / 'faults.php').read_bytes()))
        source = (root / 'setup.php').read_text(encoding='utf8')
        setup = docker('setup', 'exec', '-i', '-u', 'www-data', container, 'php', data=source.encode())
        if b'M3 installed' not in setup:
            sys.exit('activation_failed')
        default = docker('default', 'exec', '-i', '-u', 'www-data', container, 'php',
                         data=(root / 'default.php').read_bytes())
        if b'M3 default_ok' not in default:
            sys.exit('default_failed')
        print('default_ok')
        docker('enable', 'exec', '-i', container, 'sh', '-c',
               'cat > wp-content/mu-plugins/m3-enable.php',
               data=b"<?php define('WP_AUTO_CONNECTOR_M3_CLIENT','wpauto-chatgpt-publish-demo');")
        if os.environ.get('M3_PAIR_CHECK') in ('baseline', 'guarded'):
            if joint:
                sys.exit('incompatible_profiles')
            docker('form', 'exec', '-i', container, 'sh', '-c',
                   'cat > wp-content/mu-plugins/m3-form.php',
                   data=b"<?php add_action('admin_post_m3_pair',static function(){wp_nonce_field('wp_auto_connector_connect_platform');exit;});")
            if os.environ['M3_PAIR_CHECK'] == 'guarded':
                docker('guard', 'cp', str(root / 'pair-guard.php'), container + ':/var/www/html/wp-content/mu-plugins/m3-guard.php')
            out = docker('pair', 'exec', '-i', '-u', 'www-data', container, 'php',
                         data=(root / 'pair-check.php').read_bytes())
            for stage in re.findall(rb'^M3 ([a-z0-9_]{1,64})$', out, re.M):
                print(stage.decode())
            sys.exit(0 if out.endswith(b'M3 passed\n') else 'pair_unconfirmed')
        if joint:
            docker('seed-copy', 'cp', str(root / 'seed.php'), container + ':/tmp/m3-seed.php')
            docker('listen', 'exec', '-d', '-u', 'www-data', container, 'php', '/tmp/m3-seed.php')
            for suffix, args in [
                ('-pg', ['-e','POSTGRES_PASSWORD','postgres:16.10-alpine']),
                ('-node', ['-e','WEPUU_TEST_DATABASE_URL','-e','M3_LOOPBACK_FIXTURE=1',
                           '-w','/m3','node:26.11.1-bookworm-slim','sleep','1800'])]:
                docker('start'+suffix, 'run', '--pull=never','--log-driver=none','-d','--name',name+suffix,
                       '--network','container:'+container,*args)
                cleanup.append(['rm','-fv',name+suffix])
            docker('pg', 'exec',name+'-pg','sh','-c','for i in $(seq 1 90); do pg_isready -h 127.0.0.1 -U postgres && exit 0; sleep 1; done; exit 1')
            docker('source','cp',os.environ['M3_LINUX_ARCHIVE'],name+'-node:/tmp/source.tar')
            result=docker('joint','exec',name+'-node','sh','-ec',
                'tar xf /tmp/source.tar && node node_modules/typescript/bin/tsc -b --pretty false && '
                'ESBUILD_BINARY_PATH=/m3/bin/esbuild node --import tsx --test --test-reporter=tap '
                '--test-name-pattern="^(M3 isolated|M1 explicit offline|M2 creator replay)" packages/database/test/tenant-provider-http.test.ts')
            if not re.search(rb'^# pass 5$', result, re.M) or not re.search(rb'^# fail 0$', result, re.M):
                sys.exit('joint_unconfirmed')
            if b'owner_refresh_invalid_grant' not in result or b'token_refresh_invalid_grant' not in result:
                sys.exit('reconnect_unconfirmed')
            print('oauth_mcp_rotation_ok')
            sys.exit(0)
        mode = ['-e', 'M3_MCP_401_ONLY=1'] if pure else []
        out = docker('publish', 'exec', '-i', '-u', 'www-data', *mode, container, 'php',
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
