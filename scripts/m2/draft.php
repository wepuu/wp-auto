<?php
define('WP_HTTP_BLOCK_EXTERNAL', true);
define('DISABLE_WP_CRON', true);
$_SERVER['HTTP_HOST'] = 'm2.test';
require 'wp-load.php';
$actor = wp_insert_user(['user_login'=>'author_m2','user_pass'=>wp_generate_password(40),'role'=>'contributor']);
wp_set_current_user($actor);
function ability($name,$input) {
    $ability = wp_get_ability('wp-auto/'.$name);
    if (!$ability) die("M2 missing_ability\n");
    $out = $ability->execute($input);
    if (is_wp_error($out)) die('M2 '.sanitize_key($out->get_error_code())."\n");
    return $out;
}
$request = ['title'=>'M2 synthetic','idempotency_key'=>wp_generate_uuid4()];
$first = ability('post-create-draft',$request);
$id = $first['id'];
$again = ability('post-create-draft',$request);
if ($again['id'] !== $id || !$again['idempotency_replayed'] || (int)wp_count_posts()->draft !== 1) die("M2 replay_failed\n");
$read = ability('post-get',['id'=>$id]);
if ($read['id'] !== $id || $read['status'] !== 'draft' || get_the_title($id) !== $request['title']) die("M2 read_failed\n");
sleep(2);
$change = ['id'=>$id,'expected_modified_gmt'=>$read['modified_gmt'],'title'=>'M2 revised'];
ability('post-update',$change);
$change['title']='stale';
$error = wp_get_ability('wp-auto/post-update')->execute($change);
if (!is_wp_error($error) || $error->get_error_code() !== 'wp_auto_content_conflict' || get_the_title($id)!=='M2 revised') die("M2 conflict_failed\n");
update_option('m2_fixture_id',$id);
echo "M2 draft_replay_read_conflict_ok\nM2 passed\n";
