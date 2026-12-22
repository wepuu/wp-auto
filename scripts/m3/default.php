<?php
use WPAuto\Connector\Publishing;
use WPAuto\Connector\OAuth\ScopePolicy;
$_SERVER['HTTP_HOST']='127.0.0.1';
require 'wp-load.php';
$policy=new ScopePolicy();
if (Publishing::enabled() || count($policy->mappings())!==23) exit(1);
foreach ($policy->mappings() as $ability=>$scope) {
    if (!wp_has_ability($ability) || 'mcp:publish'===$scope) exit(2);
}
foreach (Publishing::TOOLS as $name) {
    if (wp_has_ability($name) || null!==$policy->required_scope($name)) exit(3);
}
wp_set_current_user(1);
$id=wp_insert_post(['post_title'=>'Legacy','post_type'=>'post','post_status'=>'draft']);
if (get_post_status($id)!=='draft' || !is_array(wp_get_ability('wp-auto/post-get')->execute(['id'=>$id]))) exit(4);
echo "M3 default_ok\n";
