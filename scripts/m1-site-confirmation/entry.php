<?php
declare(strict_types=1);

require __DIR__ . '/wp-load.php';
require '/m1-fixture/policy.php';

const M1_ORIGIN = 'https://m1-wp2.wpauto.cc';
const M1_WIDGET = 'ui://wpauto/m1-site-confirmation.html';
const M1_PREFIX = 'm1_confirm_demo_';
const M1_USER = 'm1confirm';

header('Cache-Control: no-store');
header('Referrer-Policy: same-origin');
header('X-Content-Type-Options: nosniff');

function m1_stop(int $status): never {
    http_response_code($status);
    exit;
}

function m1_json(array $output): never {
    header('Content-Type: application/json; charset=UTF-8');
    echo wp_json_encode($output);
    exit;
}

function m1_ref(string $value): bool {
    return preg_match('/^[0-9a-f]{32}$/D', $value) === 1;
}

function m1_snapshot(): ?array {
    $post = get_page_by_path('m1-fictional-schedule', OBJECT, 'post');
    $user = get_user_by('login', M1_USER);
    if (!$post || $post->post_status !== 'draft' || !$user || !user_can($user, 'edit_post', $post->ID)) {
        return null;
    }
    return [
        'site' => M1_ORIGIN,
        'article' => (int) $post->ID,
        'revision' => hash('sha256', wp_json_encode([
            $post->post_modified_gmt, $post->post_title, $post->post_content
        ])),
        'action' => 'schedule_demo',
        'publish_at' => '2027-01-05T01:00:00Z',
        'timezone' => 'Asia/Shanghai',
        'actor' => (int) $user->ID,
    ];
}

function m1_mcp(): never {
    global $wpdb;
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        m1_stop(405);
    }
    $raw = file_get_contents('php://input', false, null, 0, 16385);
    $m = is_string($raw) && strlen($raw) <= 16384 ? json_decode($raw, true) : null;
    if (!is_array($m) || ($m['jsonrpc'] ?? '') !== '2.0' || !is_string($m['method'] ?? null)) {
        m1_stop(400);
    }
    if (!array_key_exists('id', $m)) {
        m1_stop(202);
    }
    $p = $m['params'] ?? [];
    $id = $m['id'];
    $protocol = $p['protocolVersion'] ?? '';
    $versions = ['2024-11-05','2025-03-26','2025-06-18','2025-11-25'];
    $resource = ['uri' => M1_WIDGET, 'name' => 'WordPress confirmation fixture', 'mimeType' => 'text/html;profile=mcp-app'];
    $frameCsp = ['connectDomains' => [], 'resourceDomains' => [], 'frameDomains' => [M1_ORIGIN]];
    $tool = [
        'name' => 'm1_site_confirmation', 'description' => 'Show a fictional draft in a WordPress-owned confirmation form. Records only a demo receipt.',
        'inputSchema' => ['type' => 'object', 'properties' => ['scenario' => ['type' => 'string',
            'enum' => ['baseline','site_change','revision_change','schedule_change']]], 'additionalProperties' => false],
        'annotations' => ['readOnlyHint' => false, 'destructiveHint' => false, 'openWorldHint' => false],
        '_meta' => ['ui' => ['resourceUri' => M1_WIDGET], 'openai/outputTemplate' => M1_WIDGET]
    ];
    $base = ['jsonrpc' => '2.0', 'id' => $id];
    $result = match ($m['method']) {
        'initialize' => ['protocolVersion' => in_array($protocol, $versions, true) ? $protocol : '2025-11-25',
            'capabilities' => ['tools' => (object) [], 'resources' => (object) []],
            'serverInfo' => ['name' => 'wpauto-m1-site-confirmation', 'version' => '1.0.0']],
        'ping' => (object) [],
        'tools/list' => ['tools' => [$tool]],
        'resources/list' => ['resources' => [$resource]],
        'resources/templates/list' => ['resourceTemplates' => []],
        'resources/read' => ($p['uri'] ?? '') === M1_WIDGET ? ['contents' => [$resource + [
            'text' => file_get_contents('/m1-fixture/card.html'),
            '_meta' => ['ui' => ['csp' => $frameCsp], 'openai/widgetCSP' => [
                'connect_domains' => [], 'resource_domains' => [], 'frame_domains' => [M1_ORIGIN]
            ]]
        ]]] : null,
        default => null,
    };
    if ($m['method'] === 'tools/call' && ($p['name'] ?? '') === 'm1_site_confirmation') {
        $args = $p['arguments'] ?? [];
        $scenario = $args['scenario'] ?? 'baseline';
        $snapshot = m1_snapshot();
        $count = (int) $wpdb->get_var($wpdb->prepare(
            "SELECT COUNT(*) FROM {$wpdb->options} WHERE option_name LIKE %s",
            $wpdb->esc_like(M1_PREFIX) . '%'
        ));
        if (!$snapshot || !is_array($args) || array_diff(array_keys($args), ['scenario'])
            || !in_array($scenario, ['baseline','site_change','revision_change','schedule_change'], true)
            || $count >= 128) {
            m1_json($base + ['result' => ['isError' => true, 'content' => [['type' => 'text', 'text' => 'Preview unavailable.']]]]);
        }
        $ref = bin2hex(random_bytes(16));
        $entry = ['snapshot' => $snapshot, 'form_key' => bin2hex(random_bytes(24)),
            'expires' => time() + 300, 'scenario' => $scenario, 'outcome' => 'pending'];
        if (!add_option(M1_PREFIX . $ref, wp_json_encode($entry), '', false)) {
            m1_stop(503);
        }
        $result = ['content' => [['type' => 'text', 'text' => '打开独立 WordPress 确认演示。不会发布。']],
            '_meta' => ['ref' => $ref]];
    }
    m1_json($base + ($result === null
        ? ['error' => ['code' => -32601, 'message' => 'Unsupported']]
        : ['result' => $result]));
}

function m1_page(string $body, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: text/html; charset=UTF-8');
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors https://chatgpt.com https://*.web-sandbox.oaiusercontent.com");
    echo '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        . '<title>WordPress 确认演示</title><style>body{font:15px/1.6 system-ui;padding:16px;margin:0;color:CanvasText;background:Canvas}'
        . ':root{color-scheme:light dark}button,input{font:inherit;padding:.35rem .6rem}button{margin:.75rem .4rem .25rem 0}'
        . 'label{display:block}details{margin-top:.6rem}</style><main>' . $body . '</main></html>';
    exit;
}

function m1_confirm(): never {
    global $wpdb;
    $method = $_SERVER['REQUEST_METHOD'];
    $values = $method === 'POST' ? wp_unslash($_POST) : wp_unslash($_GET);
    $ref = $values['ref'] ?? null;
    if (!in_array($method, ['GET','POST'], true) || !is_string($ref) || !m1_ref($ref)) {
        m1_stop(400);
    }
    $name = M1_PREFIX . $ref;
    $stored = $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name=%s", $name));
    $entry = is_string($stored) ? json_decode($stored, true) : null;
    if (!is_array($entry)) {
        m1_stop(404);
    }
    $snapshot = $entry['snapshot'];
    if ($method === 'GET') {
        m1_page('<p>M1 隔离测试 · 不会发布</p><h2>海边散步指南</h2>'
            . '<p>目标站点：' . esc_html($snapshot['site']) . '<br>虚构草稿 #' . esc_html((string) $snapshot['article'])
            . ' · 版本 ' . esc_html(substr($snapshot['revision'], 0, 12)) . '</p>'
            . '<p>排期：2027-01-05 09:00（Asia/Shanghai）<br>UTC：' . esc_html($snapshot['publish_at']) . '</p>'
            . '<p>演示场景：' . esc_html($entry['scenario']) . '</p>'
            . '<form method="post" action="/m1-trusted-confirm">'
            . '<input type="hidden" name="ref" value="' . esc_attr($ref) . '">'
            . '<input type="hidden" name="key" value="' . esc_attr($entry['form_key']) . '">'
            . '<label>本轮演示口令<input name="demo_password" type="password" required maxlength="128" autocomplete="off"></label>'
            . '<button name="choice" value="confirm">核验并记录演示</button><button name="choice" value="cancel">取消演示</button></form>');
    }
    $key = $values['key'] ?? null;
    $password = $values['demo_password'] ?? null;
    $action = $values['choice'] ?? null;
    if (($_SERVER['HTTP_ORIGIN'] ?? '') !== M1_ORIGIN || !is_string($key) || !hash_equals($entry['form_key'], $key)
        || !is_string($password) || strlen($password) > 128 || !in_array($action, ['confirm','cancel'], true)) {
        m1_page('<p data-outcome="invalid_request">请求来源或表单核验失败。</p>', 403);
    }
    $user = wp_authenticate(M1_USER, $password);
    unset($password, $_POST['demo_password'], $values['demo_password']);
    $current = m1_snapshot();
    if (is_wp_error($user) || !$current || (int) $user->ID !== $snapshot['actor']
        || !user_can($user, 'edit_post', $snapshot['article'])) {
        m1_page('<p data-outcome="invalid_actor">测试用户核验失败。</p>', 403);
    }
    // Predefined changes apply only to the synthetic comparison state.
    $current = match ($entry['scenario']) {
        'site_change' => array_replace($current, ['site' => 'https://other-site.test']),
        'revision_change' => array_replace($current, ['revision' => 'new-fixture-revision']),
        'schedule_change' => array_replace($current, ['publish_at' => '2027-01-05T02:00:00Z']),
        default => $current,
    };
    $outcome = m1_confirmation_outcome($entry, $current, $action, time());
    if ($entry['outcome'] === 'pending') {
        $entry['outcome'] = $outcome;
        // Atomic compare-and-set across concurrent browser submissions.
        $changed = $wpdb->query($wpdb->prepare(
            "UPDATE {$wpdb->options} SET option_value=%s WHERE option_name=%s AND BINARY option_value=%s",
            wp_json_encode($entry), $name, $stored
        ));
        if ($changed === false) {
            m1_stop(503);
        }
        if ($changed !== 1) {
            $outcome = 'already_final';
        }
    }
    $message = [
        'verified_demo' => 'WordPress 已核验本次演示确认。',
        'cancelled' => '演示已取消。',
        'changed_site' => '站点已变化，拒绝确认。',
        'changed_revision' => '版本已变化，拒绝确认。',
        'changed_publish_at' => '发布时间已变化，拒绝确认。',
        'expired' => '预览已过期。',
        'already_final' => '已阻止重复提交。',
    ][$outcome] ?? '当前状态不匹配，拒绝确认。';
    m1_page('<p data-outcome="' . esc_attr($outcome) . '">' . esc_html($message) . ' 未发布文章。</p>',
        in_array($outcome, ['verified_demo','cancelled'], true) ? 200 : 409);
}

match ($_SERVER['HTTP_X_M1_FIXTURE_ROUTE'] ?? '') {
    'mcp' => m1_mcp(),
    'confirm' => m1_confirm(),
    default => m1_stop(404),
};
