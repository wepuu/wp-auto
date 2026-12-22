<?php
// CLI only, passed on stdin to a new disposable WordPress installation.
if (PHP_SAPI !== 'cli') exit(1);
define('WP_INSTALLING', true);
$_SERVER['HTTP_HOST'] = '127.0.0.1';
require 'wp-load.php';
require_once ABSPATH.'wp-admin/includes/upgrade.php';
add_filter('pre_wp_mail','__return_true');
wp_install('Local', 'fixture', 'fixture@example.test', false, '', wp_generate_password(40));
function check_m3($ok, $stage) {
    if (!$ok) { echo "M3 failed_$stage\n"; exit; }
    echo "M3 $stage\n";
}
function request_m3($curl, $path, $fields=null) {
    curl_setopt_array($curl, [CURLOPT_URL=>'http://127.0.0.1/'.$path,
        CURLOPT_RETURNTRANSFER=>true, CURLOPT_TIMEOUT=>8, CURLOPT_FOLLOWLOCATION=>false]);
    if ($fields === null) curl_setopt($curl, CURLOPT_HTTPGET, true);
    else curl_setopt($curl, CURLOPT_POSTFIELDS, http_build_query($fields));
    $response = curl_exec($curl);
    if ($response === false) echo "M3 curl_".curl_errno($curl)."\n";
    if (is_string($response) && str_contains($response,'login_error')) echo "M3 form_error\n";
    return json_decode((string)$response, true);
}
function login_m3($name, $path, $password=null) {
    $password ??= wp_generate_password(36, false);
    $uid = username_exists($name);
    if (!$uid) $uid = wp_insert_user(['user_login'=>$name,'user_pass'=>$password,'role'=>'author']);
    $curl = curl_init();
    curl_setopt($curl, CURLOPT_COOKIEFILE, '');
    request_m3($curl, 'wp-login.php');
    $target = home_url('/'.$path);
    request_m3($curl, 'wp-login.php', ['redirect_to'=>$target,'log'=>$name,'pwd'=>$password,'testcookie'=>1]);
    check_m3(is_int($uid), 'created');
    check_m3(home_url()==='http://127.0.0.1','home');
    echo "M3 http_".curl_getinfo($curl,CURLINFO_HTTP_CODE)."\n";
    check_m3(curl_getinfo($curl,CURLINFO_HTTP_CODE) === 302,'login');
    check_m3(curl_getinfo($curl,CURLINFO_REDIRECT_URL)===$target,'return_target');
    return [$uid,$curl,$password];
}
$ref = wp_generate_uuid4();
$url = 'm3-demo.php?ref='.$ref;
[$uid,$user,$password] = login_m3('author_one',$url);
[, $other] = login_m3('author_two',$url);
$id = wp_insert_post(['post_title'=>'Fixture','post_content'=>'draft','post_status'=>'draft','post_author'=>$uid]);
$base = ['article'=>$id,'actor'=>$uid,'revision'=>['draft',''],'site'=>1,'action'=>'schedule',
    'timezone'=>'UTC','publish_at'=>time()+3600,'active'=>true,'resource'=>'local','tenant'=>1,
    'client'=>1,'grant'=>1,'subject'=>1];
$entry = ['snapshot'=>$base,'outcome'=>'pending','expires'=>time()+300,'ref'=>$ref];
update_option('m3_context',$base);
update_option('m3_intent',$entry);

check_m3(request_m3(curl_init(),$url)==='login_required','anonymous');
check_m3(request_m3($other,$url)==='wrong_actor','wrong_actor');
$view = request_m3($user,$url);
check_m3(($view['preview']??null)===$base && !empty($view['nonce']),'preview');
$send = function ($action='confirm') use (&$user, &$url, &$view) {
    return request_m3($user,$url,['nonce'=>$view['nonce'],'action'=>$action]);
};
check_m3(request_m3($user,$url,['confirmed'=>true])==='invalid_nonce','forged');
foreach (['tenant','client','grant','resource','subject','site','publish_at','timezone','action'] as $key) {
    update_option('m3_context',[$key=>'other']+$base);
    check_m3($send()==='changed_'.$key, $key);
}
update_option('m3_context',['active'=>false]+$base);
check_m3($send()==='revoked','revoked');
update_option('m3_context',$base);
update_post_meta($id,'demo_seo','changed');
check_m3($send()==='changed_revision','seo');
delete_post_meta($id,'demo_seo');
wp_update_post(['ID'=>$id,'post_content'=>'edited']);
check_m3($send()==='changed_revision','revision');
wp_update_post(['ID'=>$id,'post_content'=>'draft']);
$actor = new WP_User($uid);
$actor->set_role('contributor');
check_m3($send()==='denied','permission');
$actor->set_role('author');
update_option('m3_intent',['expires'=>time()-1]+$entry);
check_m3($send()==='expired','expired');
update_option('m3_intent',$entry);
check_m3($send('cancel')==='cancelled' && $send()==='already_final','cancel');
global $wpdb;
$entry['ref'] = wp_generate_uuid4();
update_option('m3_intent',$entry);
check_m3($send()==='missing','old_link');
$url = 'm3-demo.php?ref='.$entry['ref'];
check_m3(request_m3($user,$url,['nonce'=>$view['nonce'],'action'=>'confirm'])==='invalid_nonce','old_form');
$prior = request_m3($user,$url);
check_m3(request_m3(curl_init(),$url)==='login_required','fallback');
[, $user] = login_m3('author_one',$url,$password);
check_m3(request_m3($user,$url,['nonce'=>$prior['nonce'],'action'=>'confirm'])==='invalid_nonce','other_session');
$view = request_m3($user,$url);
check_m3($view['preview']===$prior['preview'],'same_preview');
check_m3($send()==='verified_demo','verified');
check_m3($send()==='already_final','once');
check_m3($wpdb->get_var($wpdb->prepare("SELECT post_status FROM $wpdb->posts WHERE ID=%d",$id))==='draft','passed');
