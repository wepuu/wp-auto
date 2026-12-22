<?php
define('WP_HTTP_BLOCK_EXTERNAL', true);
define('DISABLE_WP_CRON', true);
$_SERVER['HTTP_HOST'] = 'm2.test';
require 'wp-load.php';
require_once ABSPATH.'wp-admin/includes/image.php';
$id = (int)get_option('m2_fixture_id');
$user = wp_set_current_user((int)get_post_field('post_author',$id));
function check_write($tool, $args, $conflict) {
    $ability = wp_get_ability('wp-auto/'.$tool);
    if (!$ability) die("M2 missing_ability\n");
    $result = $ability->execute($args);
    if (is_wp_error($result)) die('M2 '.sanitize_key($result->get_error_code())."\n");
    $repeat = $ability->execute($args);
    if (is_wp_error($repeat) || ($tool === 'seo-update' ? !$repeat['no_op'] : $repeat['changed'] !== false)) {
        die("M2 repeat_failed\n");
    }
    if ($tool === 'taxonomy-assign') {
        $other = wp_insert_term('M2 alternative',$args['taxonomy']);
        $args['term_ids'] = [(int)$other['term_id']];
    } elseif ($tool === 'media-set-featured') {
        $args['media_id'] = wp_insert_attachment(['post_mime_type'=>'image/png','post_status'=>'inherit',
            'post_title'=>'Other'],get_attached_file($args['media_id']),$args['target_id']);
    } else {
        $args['title'] = 'Stale replacement';
    }
    $stale = $ability->execute($args);
    if (!is_wp_error($stale) || $stale->get_error_code() !== $conflict) die("M2 stale_check_failed\n");
}
if (!$id || current_user_can('publish_posts')) die("M2 actor_failed\n");
foreach (['category','post_tag'] as $taxonomy) {
    $term = wp_insert_term('M2 fixture',$taxonomy);
    if (is_wp_error($term)) die("M2 term_setup_failed\n");
    $ids = [(int)$term['term_id']];
    $read = fn() => wp_get_object_terms($id,$taxonomy,['fields'=>'ids']);
    check_write('taxonomy-assign',['taxonomy'=>$taxonomy,'target_id'=>$id,'term_ids'=>$ids,
        'expected_term_ids'=>$read()],'wp_auto_taxonomy_conflict');
    if ($read() !== $ids) die("M2 term_read_failed\n");
}
echo "M2 category_tag_ok\n";
$upload = wp_upload_bits('fixture.png',null,file_get_contents(glob(ABSPATH.'wp-includes/images/*.png')[0]));
if ($upload['error']) die("M2 image_setup_failed\n");
$media = wp_insert_attachment(['post_mime_type'=>'image/png','post_status'=>'inherit','post_title'=>'Fixture'],$upload['file'],$id);
wp_update_attachment_metadata($media,wp_generate_attachment_metadata($media,$upload['file']));
$args = ['target_id'=>$id,'media_id'=>$media,'expected_featured_media_id'=>0];
if (!is_wp_error(wp_get_ability('wp-auto/media-set-featured')->execute($args))) die("M2 low_privilege_failed\n");
$user->add_cap('upload_files');
check_write('media-set-featured',$args,'wp_auto_featured_media_conflict');
if (get_post_thumbnail_id($id)!==$media) die("M2 image_read_failed\n");
echo "M2 featured_media_ok\n";
$user->add_cap('rank_math_onpage_general');
$seo = wp_get_ability('wp-auto/seo-get');
$state = $seo->execute(['id'=>$id]);
if (is_wp_error($state)) die('M2 '.sanitize_key($state->get_error_code())."\n");
check_write('seo-update',['id'=>$id,'expected_state_token'=>$state['state_token'],
    'title'=>'M2 title','description'=>'M2 description'],'wp_auto_seo_conflict');
$after = $seo->execute(['id'=>$id]);
if (is_wp_error($after) || $after['title']!=='M2 title' || $after['description']!=='M2 description'
    || get_post_status($id)!=='draft' || (int)wp_count_posts()->draft!==1 || current_user_can('publish_posts')) die("M2 seo_read_failed\n");
echo "M2 rank_math_ok\nM2 passed\n";
