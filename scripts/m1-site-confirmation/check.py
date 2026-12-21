"""Disposable M1 WordPress fixture check. Read the demo password from stdin."""
import json
import re
import subprocess
import sys
from urllib.parse import urlencode

base = 'https://m1-wp2.wpauto.cc'
password = sys.stdin.readline().rstrip('\r\n')
if not password:
    raise SystemExit('demo_password_missing')

def request(path, body=None, content_type=None, origin=None):
    cmd = ['curl', '--silent', '--show-error', '--max-time', '12', '--proto', '=https',
           '--write-out', '\n%{http_code}', base + path]
    if body is not None:
        cmd += ['--header', 'Content-Type: ' + content_type, '--data-binary', '@-']
    if origin:
        cmd += ['--header', 'Origin: ' + origin]
    res = subprocess.run(cmd, input=None if body is None else body.encode(),
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    text, status = res.stdout.decode().rsplit('\n', 1)
    return int(status), text

def rpc(method, params):
    status, body = request('/m1-trusted-mcp',
                           json.dumps(dict(jsonrpc='2.0', id=1, method=method, params=params)),
                           'application/json')
    assert status == 200, 'mcp_status'
    return json.loads(body)

def form(scenario):
    result = rpc('tools/call', {'name': 'm1_site_confirmation',
                                'arguments': {'scenario': scenario}})['result']
    ref = result['_meta']['ref']
    status, html = request('/m1-trusted-confirm?ref=' + ref)
    assert status == 200, 'confirmation_page_status'
    challenge = re.search(r'name="key" value="([a-f0-9]{48})"', html)
    assert challenge, 'form_challenge'
    return ref, challenge[1]

def verify(pending, reason, status, *, choice='confirm', credential=None, origin=base):
    ref, key = pending
    code, html = request('/m1-trusted-confirm',
                         urlencode(dict(ref=ref, key=key, choice=choice,
                                        demo_password=password if credential is None else credential)),
                         'application/x-www-form-urlencoded', origin)
    assert code == status and ('data-outcome="' + reason + '"') in html, (code, reason)

assert len(rpc('tools/list', {})['result']['tools']) == 1
assert rpc('tools/call', {'name': 'publish', 'arguments': {}})['error']['code'] == -32601
pending = form('baseline')
verify(pending, 'invalid_request', 403, origin=None)
verify(pending, 'invalid_request', 403, origin='https://other.test')
verify(pending, 'invalid_actor', 403, credential='wrong-demo-password')
verify(pending, 'verified_demo', 200)
verify(pending, 'already_final', 409)
pending = form('baseline')
verify(pending, 'cancelled', 200, choice='cancel')
verify(pending, 'already_final', 409)
for scenario, reason in [('site_change', 'changed_site'), ('revision_change', 'changed_revision'),
                         ('schedule_change', 'changed_publish_at')]:
    verify(form(scenario), reason, 409)
print('live_wordpress_fixture_checks_passed')
