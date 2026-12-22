<?php
// Disposable local HTTP fixture. No publication handler.
if (!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1','::1'], true)) exit;
require __DIR__.'/wp-load.php';
if (wp_get_environment_type() !== 'local' || home_url() !== 'http://127.0.0.1') exit;
require __DIR__.'/m1-policy.php';
nocache_headers();
function finish_m3($stage) {
    header('Content-Type: application/json');
    exit(wp_json_encode($stage));
}
if (!is_user_logged_in()) finish_m3('login_required');
$entry = get_option('m3_intent');
if (!$entry || ($_GET['ref'] ?? '') !== $entry['ref']) finish_m3('missing');
$current = get_option('m3_context');
$id = $entry['snapshot']['article'];
$current['actor'] = get_current_user_id();
$current['revision'] = [get_post_field('post_content', $id, 'raw'), get_post_meta($id, 'demo_seo', true)];
if ($entry['snapshot']['actor'] !== $current['actor']) finish_m3('wrong_actor');
if (!current_user_can('edit_post', $id) || !current_user_can('publish_posts')) finish_m3('denied');
if (get_post_status($id) !== 'draft') finish_m3('changed_status');
if (!$current['active']) finish_m3('revoked');
foreach (['tenant','client','grant','resource','subject'] as $key)
    if ($entry['snapshot'][$key] !== $current[$key]) finish_m3('changed_'.$key);
$key = 'm3-'.$entry['ref'];
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    finish_m3(['nonce'=>wp_create_nonce($key), 'preview'=>$entry['snapshot']]);
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !wp_verify_nonce($_POST['nonce'] ?? '', $key))
    finish_m3('invalid_nonce');
$decision = m1_confirmation_outcome($entry, $current, $_POST['action'] ?? '', time());
if (!in_array($decision, ['verified_demo','cancelled'], true)) finish_m3($decision);
global $wpdb;
$next = $entry;
$next['outcome'] = $decision;
$rows = $wpdb->query($wpdb->prepare(
    "UPDATE $wpdb->options SET option_value=%s WHERE option_name='m3_intent' AND BINARY option_value=%s",
    maybe_serialize($next), maybe_serialize($entry)
));
finish_m3($rows === 1 ? $decision : 'already_final');
