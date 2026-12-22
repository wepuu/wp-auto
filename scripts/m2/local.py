"""Disposable offline WordPress test. Pass plugin directory, Rank Math zip and optional --combined."""
import hashlib
import os
import re
import secrets
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

combined = sys.argv[3:] == ['--combined']
if not combined and len(sys.argv) != 3:
    sys.exit('usage: local.py PLUGIN RANK_ZIP [--combined]')
plugin, rank = (Path(p).resolve(strict=True) for p in sys.argv[1:3])
if hashlib.sha256(rank.read_bytes()).hexdigest() != '06b7b30b0d7f350fae929519c9c5265488c7b1f24ebe5650988de90975a1e73f':
    sys.exit('rank_hash_mismatch')
name = 'wpauto-m2-' + secrets.token_hex(6)
env = dict(os.environ, MARIADB_RANDOM_ROOT_PASSWORD='1', MARIADB_USER='m2',
           MARIADB_DATABASE='wordpress', MARIADB_PASSWORD=secrets.token_urlsafe(30))
env['WORDPRESS_DB_PASSWORD'] = env['MARIADB_PASSWORD']
cleanup = []


def docker(stage, *args, data=None):
    result = subprocess.run(['docker', *args], input=data, capture_output=True, env=env)
    if result.returncode:
        sys.exit(stage + '_failed')
    return result.stdout


with TemporaryDirectory() as tmp:
    with ZipFile(rank) as archive:
        archive.extractall(tmp)
    try:
        docker('network', 'network', 'create', '--internal', '--subnet', '10.253.102.0/24', name)
        cleanup.append(['network', 'rm', name])
        for role, args in [
            ('db', ['-e', 'MARIADB_RANDOM_ROOT_PASSWORD', '-e', 'MARIADB_DATABASE',
                    '-e', 'MARIADB_USER', '-e', 'MARIADB_PASSWORD', 'mariadb:11.8.5']),
            ('wp', ['-e', 'WORDPRESS_DB_HOST=db', '-e', 'WORDPRESS_DB_USER=m2',
                    '-e', 'WORDPRESS_DB_PASSWORD', '-e', 'WORDPRESS_DB_NAME=wordpress',
                    '-v', f'{plugin}:/var/www/html/wp-content/plugins/wepuu-auto-connector:ro',
                    '-v', f'{tmp}/seo-by-rank-math:/var/www/html/wp-content/plugins/seo-by-rank-math:ro',
                    *(['-e', "WORDPRESS_CONFIG_EXTRA=define('WP_ENVIRONMENT_TYPE', 'local');"] if combined else []),
                    'wordpress:6.9.4-php8.3-apache' if combined else 'wordpress:php8.4'])]:
            container = name + '-' + role
            docker(role, 'run', '--pull=never', '-d', '--name', container, '--network', name,
                   '--network-alias', role, *args)
            cleanup.append(['rm', '-fv', container])
        docker('ready', 'exec', name + '-db', 'sh', '-c',
               'for i in $(seq 1 90); do healthcheck.sh --connect --innodb_initialized && exit 0; sleep 1; done; exit 1')
        docker('core', 'exec', name + '-wp', 'sh', '-c',
               'for i in $(seq 1 60); do test -s wp-config.php && exit 0; sleep 1; done; exit 1')
        for stage in ['setup', 'draft', 'combined' if combined else 'enrich']:
            source = Path(__file__).with_name(stage + '.php')
            out = docker(stage, 'exec', '-i', '-u', 'www-data', name + '-wp', 'php',
                         data=source.read_bytes())
            for line in re.findall(rb'M2 [a-z0-9_]{1,64}\n', out):
                print(line.decode().strip(), flush=True)
            if b'M2 passed\n' not in out:
                sys.exit(stage + '_not_confirmed')
    finally:
        errors = [args[0] for args in reversed(cleanup)
                  if subprocess.run(['docker', *args], capture_output=True).returncode]
        print('cleanup_failures', len(errors))
        if errors:
            sys.exit('cleanup_incomplete')
