<?php
// Runs only inside the disposable local.py container. No external network or WP credentials in output.
$_SERVER['HTTP_HOST'] = 'm2.test';
require 'wp-load.php';
require_once ABSPATH . 'wp-admin/includes/image.php';
function verify_m2($ok, $stage) {
    if (!$ok) die("M2 ".$stage."_failed\n");
}
verify_m2(wp_get_environment_type() === 'local' && get_bloginfo('version') === '6.9.4'
    && PHP_MAJOR_VERSION === 8 && PHP_MINOR_VERSION === 3 && RANK_MATH_VERSION === '1.0.278', 'environment');
$id = (int)get_option('m2_fixture_id');
$user = wp_set_current_user((int)get_post_field('post_author', $id));
verify_m2($id && $user->user_login === 'author_m2' && !current_user_can('publish_posts'), 'identity');
$user->add_cap('upload_files');
$user->add_cap('rank_math_onpage_general');
foreach (['category', 'post_tag'] as $tax) {
    $term = wp_insert_term('M2 fixture', $tax);
    verify_m2(!is_wp_error($term), 'term_fixture');
}
$image = wp_upload_bits('fixture.png', null, file_get_contents(glob(ABSPATH.'wp-includes/images/*.png')[0]));
verify_m2(!$image['error'], 'media_fixture');
$media = wp_insert_attachment(['post_mime_type'=>'image/png', 'post_status'=>'inherit',
    'post_title'=>'M2 fixture'], $image['file']);
wp_update_attachment_metadata($media, wp_generate_attachment_metadata($media, $image['file']));
$key = WP_Application_Passwords::create_new_application_password($user->ID, ['name'=>'Local M2']);
verify_m2(!is_wp_error($key), 'application_password');

function rpc_m2($method, $params) {
    global $user, $key;
    static $session = '', $sequence = 0;
    $request = ['jsonrpc'=>'2.0','method'=>$method,'params'=>(object)$params];
    $notification = $method === 'notifications/initialized';
    if (!$notification) $request['id'] = ++$sequence;
    $headers = ['Host: m2.test', 'Content-Type: application/json', 'Accept: application/json, text/event-stream'];
    if ($session !== '') {
        $headers[] = 'Mcp-Session-Id: '.$session;
        $headers[] = 'MCP-Protocol-Version: 2025-06-18';
    }
    $ch = curl_init('http://127.0.0.1/?rest_route=/wp-auto/mcp');
    curl_setopt_array($ch, [
        CURLOPT_POSTFIELDS => wp_json_encode($request), CURLOPT_HTTPHEADER => $headers,
        CURLOPT_USERPWD => $user->user_login.':'.$key[0], CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 12, CURLOPT_PROXY => '',
        CURLOPT_HEADERFUNCTION => function($ch, $line) use (&$session) {
            if (stripos($line, 'mcp-session-id:') === 0) $session = trim(explode(':', $line, 2)[1]);
            return strlen($line);
        },
    ]);
    $raw = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    verify_m2($status === 200 || ($notification && $status === 202), 'http_'.$status);
    if ($notification) return;
    $message = json_decode($raw, true);
    verify_m2(isset($message['result']) && $message['id'] === $sequence, 'rpc_'.$sequence);
    return $message['result'];
}
function tool_m2($name, $args) {
    static $count = 0;
    echo 'M2 step_'.(++$count).'_'.str_replace('-', '_', $name)."\n";
    $result = rpc_m2('tools/call', ['name'=>'wp-auto-'.$name, 'arguments'=>(object)$args]);
    verify_m2(empty($result['isError']), 'tool_'.$count);
    $data = $result['structuredContent'] ?? json_decode($result['content'][0]['text'] ?? '', true);
    verify_m2(is_array($data), 'shape_'.$count);
    return $data;
}
$init = rpc_m2('initialize', ['protocolVersion'=>'2025-06-18', 'capabilities'=>(object)[],
    'clientInfo'=>['name'=>'m2-local','version'=>'1']]);
verify_m2($init['protocolVersion'] === '2025-06-18', 'protocol');
rpc_m2('notifications/initialized', []);
$target = ['id'=>$id];
$matches = tool_m2('posts-search', ['status'=>'draft','search'=>'M2 revised']);
verify_m2(array_column($matches['items'], 'id') === [$id], 'draft');
$post = tool_m2('post-get', $target);
foreach (['category'=>['categories-list','categories'], 'post_tag'=>['tags-list','tags']] as $taxonomy=>[$list,$field]) {
    $terms = tool_m2($list, ['search'=>'M2 fixture']);
    verify_m2(count($terms['items']) === 1, 'unique_term');
    $desired = array_merge($post[$field], [$terms['items'][0]['id']]);
    sort($desired);
    tool_m2('taxonomy-assign', ['target_id'=>$id, 'taxonomy'=>$taxonomy,
        'term_ids'=>$desired, 'expected_term_ids'=>$post[$field]]);
    $post = tool_m2('post-get', $target);
    // post-get follows WP term ordering. taxonomy-assign compares numeric ID sets.
    $returned = $post[$field];
    sort($returned, SORT_NUMERIC);
    verify_m2($returned === $desired, 'taxonomy_readback');
    if ($post[$field] !== $desired) echo "M2 term_order_differs\n";
}
$images = tool_m2('media-search', ['search'=>'M2 fixture']);
verify_m2(array_column($images['items'], 'id') === [$media], 'unique_image');
verify_m2(tool_m2('media-get', ['id'=>$media])['id'] === $media, 'image_read');
tool_m2('media-set-featured', ['target_id'=>$id,'media_id'=>$media,
    'expected_featured_media_id'=>$post['featured_media_id']]);
$after = tool_m2('post-get', $target);
verify_m2($after['featured_media_id'] === $media && $after['categories'] === $post['categories']
    && $after['tags'] === $post['tags'] && $after['status'] === 'draft', 'media_readback');
$seo = tool_m2('seo-get', $target);
tool_m2('seo-update', $target + ['expected_state_token'=>$seo['state_token'],
    'title'=>'M2 title','description'=>'M2 description']);
$final = tool_m2('seo-get', $target);
verify_m2($final['title'] === 'M2 title' && $final['description'] === 'M2 description'
    && $final['status'] === 'draft' && (int)wp_count_posts()->draft === 1, 'seo_readback');
echo "M2 passed\n";
