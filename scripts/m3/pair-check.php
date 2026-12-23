<?php
use WPAuto\Connector\Pairing\ConnectionSettings;
if (PHP_SAPI !== 'cli') exit(1);
$_SERVER['HTTP_HOST']='127.0.0.1';
require 'wp-load.php';
if (home_url() !== 'http://127.0.0.1' || wp_get_environment_type() !== 'local' || get_userdata(1)->user_login !== 'fixture') exit(1);
wp_set_current_user(1);
update_option('permalink_structure','/%postname%/');
$GLOBALS['wp_rewrite']->init();
$s=new ConnectionSettings();
if (!$s->enable('https://auth.example.test','https://auth.example.test','12345678-1234-4123-8123-123456789abc')) exit(1);
$pw=wp_generate_password(32,false);
wp_set_password($pw,1);
$c=curl_init();
curl_setopt_array($c,[CURLOPT_COOKIEFILE=>'',CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>5]);
function send3($path,$form=null){
    global $c;
    curl_setopt($c,CURLOPT_URL,home_url($path));
    if ($form===null)curl_setopt($c,CURLOPT_HTTPGET,true);
    else curl_setopt($c,CURLOPT_POSTFIELDS,http_build_query($form));
    return curl_exec($c);
}
send3('/wp-login.php');
send3('/wp-login.php',['log'=>'fixture','pwd'=>$pw,'testcookie'=>1]);
$html=send3('/wp-admin/admin-post.php?action=m3_pair');
if (!preg_match('/name="_wpnonce" value="([^"]+)"/',$html,$m))exit(2);
$form=['action'=>'wp_auto_connector_connect_platform','_wpnonce'=>$m[1]];
send3('/wp-admin/admin-post.php',$form);
if (!str_starts_with(curl_getinfo($c,CURLINFO_REDIRECT_URL),'https://auth.example.test/v1/pairing/start#payload='))exit(3);
echo "M3 initial_redirect_ok\n";
function state3(){
    global $wpdb;
    return $wpdb->get_var("SELECT option_value FROM $wpdb->options WHERE option_name='wp_auto_connector_pairing_state'");
}
$initial=state3();
if (!$initial)exit(4);
send3('/wp-admin/admin-post.php',$form);
if (is_file(WPMU_PLUGIN_DIR.'/m3-guard.php')) {
    if (curl_getinfo($c,CURLINFO_HTTP_CODE)!==409 || state3()!==$initial)exit(5);
    echo "M3 duplicate_preserved\n";
} else {
    if (state3() || !str_contains(curl_getinfo($c,CURLINFO_REDIRECT_URL),'platform_status=pairing_failed'))exit(6);
    echo "M3 duplicate_cleared\n";
}
echo "M3 passed\n";
