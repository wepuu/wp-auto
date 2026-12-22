<?php
// CLI only, one bootstrap on the isolated test network's shared loopback.
// The handshake carries public test metadata only. No access or refresh tokens.
use WPAuto\Connector\Publishing;
use WPAuto\Connector\Pairing\ConnectionSettings;
use WPAuto\Connector\OAuth\RevocationStateRepository;
use WPAuto\Connector\OAuth\JwksCache;
use WPAuto\Connector\Grants\LocalGrantRepository;

if (PHP_SAPI !== 'cli') exit(1);
$_SERVER['HTTP_HOST']='127.0.0.1';
require 'wp-load.php';
if (!Publishing::enabled() || home_url()!=='http://127.0.0.1') exit(2);
wp_set_current_user(1);
update_option('permalink_structure','/%postname%/');
$GLOBALS['wp_rewrite']->init();
$listener=stream_socket_server('tcp://127.0.0.1:41893');
$client=stream_socket_accept($listener,300);
if (!$client) exit(3);
fclose($listener);
stream_set_timeout($client,5);
$data=json_decode(fgets($client,16384),true,16,JSON_THROW_ON_ERROR);
$settings=new ConnectionSettings();
$issuer='https://auth.tenant-p3d.example.test';
$site='site_P3D_TENANT_A';
$identity=(new WPAuto\Connector\Pairing\SiteIdentityRepository())->get_or_create();
$kid=$identity->kid();
$settings->enable($issuer,$issuer,$data['tenant']);
$settings->mark_pending();
if (!(new RevocationStateRepository())->initialize_for_pairing($site)) exit(4);
if (!$settings->mark_active($site,$kid,$data['pem'],$data['jwk']['kid'])) exit(5);
$g=new LocalGrantRepository();
$g->activate('grant_P3D_TENANT_A',1,$site,WP_AUTO_CONNECTOR_M3_CLIENT,Publishing::SCOPES,$settings->load()['resource'],$kid);
update_option(JwksCache::OPTION_NAME,['version'=>'1','issuer'=>$issuer,'fetched_at'=>time(),'keys'=>[$data['jwk']]],false);
(new Publishing(new WPAuto\Connector\OAuth\BearerRequestContext()))->install();
$id=wp_insert_post(['post_type'=>'post','post_status'=>'draft','post_title'=>'Local integration']);
if (!$id) exit(6);
$listener=stream_socket_server('tcp://127.0.0.1:41894');
fwrite($client,json_encode(['id'=>$id,'siteKey'=>$identity->public_jwk()]));
fclose($client);
// Only in this CLI process, route the signed check to the local test server.
add_filter('pre_http_request',function($v,$args,$url)use($data,$issuer) {
    if ($url!==$issuer.'/v1/publish/check') return $v;
    $curl=curl_init('http://127.0.0.1:'.(int)$data['port'].'/v1/publish/check');
    curl_setopt_array($curl,[CURLOPT_POSTFIELDS=>$args['body'],CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>4,
        CURLOPT_HTTPHEADER=>['Content-Type: application/x-www-form-urlencoded']]);
    $body=curl_exec($curl);
    return ['response'=>['code'=>curl_getinfo($curl,CURLINFO_HTTP_CODE)],'body'=>$body];
},10,3);
foreach([true,false] as $expected) {
    $peer=stream_socket_accept($listener,90);
    if (!$peer) exit(7);
    $binding=['site'=>$settings->load(),'client_id'=>WP_AUTO_CONNECTOR_M3_CLIENT,
        'grant_id'=>'grant_P3D_TENANT_A','subject_id'=>$data['subject']];
    $ok=WPAuto\Connector\PublishingCheck::active($binding);
    fwrite($peer,$ok?'active':'denied');
    fclose($peer);
}
