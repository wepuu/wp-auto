<?php
use WPAuto\Connector\Publishing;
use WPAuto\Connector\Grants\LocalGrantRepository;
use WPAuto\Connector\Pairing\ConnectionSettings;
use WPAuto\Connector\OAuth\RevocationStateRepository;
$_SERVER['HTTP_HOST']='127.0.0.1';
require 'wp-load.php';
function ok($value,$stage) {
    if (!$value) { echo "M3 fail_$stage\n";exit; }
    echo "M3 $stage\n";
}
function request3($url,$form=null) {
    global $curl;
    curl_setopt($curl,CURLOPT_URL,$url);
    if ($form===null) curl_setopt($curl,CURLOPT_HTTPGET,true);
    else curl_setopt($curl,CURLOPT_POSTFIELDS,http_build_query($form));
    return curl_exec($curl);
}
function review3($r,$choice='approve') {
    $html=request3($r['review_url']);
    ok(is_string($html)&&preg_match('/name="_wpnonce" value="([^"]+)"/',$html,$matches),'form');
    return request3($r['review_url'],['_wpnonce'=>$matches[1],'choice'=>$choice]);
}
function call3($i,$args) {
    return tool3(['publish-prepare','publish-status','publish-cancel'][$i],$args);
}
function status3($r) {
    return call3(1,['ref'=>$r['ref']])['status'];
}
function draft3() {
    return wp_insert_post(['post_type'=>'post','post_title'=>'Demo','post_status'=>'draft','post_content'=>'First']);
}
function prep3($id,$op='publish',$data=[]) {
    $r=call3(0,['id'=>$id,'operation'=>$op]+$data);
    if (is_wp_error($r)) echo 'M3 '.sanitize_key($r->get_error_code())."\n";
    ok(is_array($r)&&isset($r['review_url']),'prepare');
    return $r;
}
set_exception_handler(function($e){echo "M3 exception_".sanitize_key(basename($e->getFile(),'.php'))."_".$e->getLine()."\n";});
wp_set_current_user(1);
update_option('permalink_structure','/%postname%/');
$GLOBALS['wp_rewrite']->init();
$settings=new ConnectionSettings();
$site='site_M3local0001';
$kid=(new WPAuto\Connector\Pairing\SiteIdentityRepository())->get_or_create()->kid();
$grant='grant_M3local001';
$settings->enable('https://auth.example.test','https://auth.example.test','12345678-1234-4123-8123-123456789abc');
$settings->mark_pending();
ok((new RevocationStateRepository())->initialize_for_pairing($site),'revocation_init');
$key=openssl_pkey_new(['private_key_bits'=>2048]);
$detail=openssl_pkey_get_details($key);
$public=$detail['key'];
ok($settings->mark_active($site,$kid,$public,'platform_key_001'),'active');
$g=new LocalGrantRepository();
ok($g->activate($grant,1,$site,WP_AUTO_CONNECTOR_M3_CLIENT,Publishing::SCOPES,$settings->load()['resource'],$kid),'grant');
$pub=new Publishing(new WPAuto\Connector\OAuth\BearerRequestContext());
$pub->install();
$id=draft3();
$issuer='https://auth.example.test';
$jwk=['kid'=>'platform_key_001','alg'=>'RS256','use'=>'sig','kty'=>'RSA',
      'n'=>Firebase\JWT\JWT::urlsafeB64Encode($detail['rsa']['n']),
      'e'=>Firebase\JWT\JWT::urlsafeB64Encode($detail['rsa']['e'])];
update_option(WPAuto\Connector\OAuth\JwksCache::OPTION_NAME,
    ['version'=>'1','issuer'=>$issuer,'fetched_at'=>time(),'keys'=>[$jwk]],false);
$claims=['iss'=>$issuer,'aud'=>$settings->load()['resource'],'sub'=>'local_actor',
    'tenant_id'=>$settings->load()['tenant_id'],'site_id'=>$site,'grant_id'=>$grant,
    'client_id'=>WP_AUTO_CONNECTOR_M3_CLIENT,'scope'=>'mcp:read mcp:publish',
    'iat'=>time(),'nbf'=>time(),'exp'=>time()+290,'jti'=>'local_token'];
$sign=fn($c)=>Firebase\JWT\JWT::encode($c,$key,'RS256','platform_key_001',['typ'=>'at+jwt']);
$verifier=new WPAuto\Connector\OAuth\AccessTokenVerifier();
foreach(['site_id'=>'other_site','tenant_id'=>'other_tenant','client_id'=>'other_client','aud'=>'https://other.test/wp-json/wp-auto/mcp','scope'=>'mcp:read'] as $field=>$value) {
    $denied=false;
    try { $verifier->verify($sign([$field=>$value]+$claims)); } catch(RuntimeException) { $denied=true; }
    ok($denied,'deny_'.$field);
}
$token=$sign($claims);
ok($verifier->verify($token)['user_id']===1,'verified');
ok(is_wp_error(wp_get_ability(Publishing::TOOLS[0])->execute(['id'=>$id,'operation'=>'publish'])),'direct_denied');
function rpc3($method, $params) {
    global $token;
    static $session = '', $sequence = 0;
    $request = ['jsonrpc'=>'2.0','method'=>$method,'params'=>(object)$params];
    $notification = $method === 'notifications/initialized';
    if (!$notification) $request['id'] = ++$sequence;
    $headers = ['Authorization: Bearer '.$token, 'Content-Type: application/json', 'Accept: application/json, text/event-stream'];
    if ($session !== '') {
        $headers[] = 'Mcp-Session-Id: '.$session;
        $headers[] = 'MCP-Protocol-Version: 2025-06-18';
    }
    $ch = curl_init('http://127.0.0.1/?rest_route=/wp-auto/mcp');
    curl_setopt_array($ch, [
        CURLOPT_POSTFIELDS => wp_json_encode($request), CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 12, CURLOPT_PROXY => '',
        CURLOPT_HEADERFUNCTION => function($ch, $line) use (&$session) {
            if (stripos($line, 'mcp-session-id:') === 0) $session = trim(explode(':', $line, 2)[1]);
            return strlen($line);
        },
    ]);
    $raw = curl_exec($ch);
    $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    ok($status === 200 || ($notification && $status === 202), 'http_'.$status);
    if ($notification) return;
    $message = json_decode($raw, true);
    ok(isset($message['result']) && $message['id'] === $sequence, 'rpc_'.$sequence);
    return $message['result'];
}
function tool3($name, $args) {
    static $count = 0;
    echo 'M3 step_'.(++$count).'_'.str_replace('-', '_', $name)."\n";
    $result = rpc3('tools/call', ['name'=>'wp-auto-'.$name, 'arguments'=>(object)$args]);
    if($name==='publish-prepare'){
        global $cards;
        $meta=$result['_meta']??[];
        ok(isset($meta['ref'],$meta['proof'],$meta['before']['modified']) && strlen($meta['proof'])===48,'widget_ref');
        $cards[$meta['ref']]=$meta;
        ok(!str_contains(wp_json_encode(array_diff_key($result,['_meta'=>1])),$meta['proof']),'no_model_proof');
    }
    ok(empty($result['isError']), 'tool_'.$count);
    $data = $result['structuredContent'] ?? json_decode($result['content'][0]['text'] ?? '', true);
    ok(is_array($data), 'shape_'.$count);
    return $data;
}
$init = rpc3('initialize', ['protocolVersion'=>'2025-06-18', 'capabilities'=>(object)[],
    'clientInfo'=>['name'=>'m2-local','version'=>'1']]);
ok($init['protocolVersion'] === '2025-06-18', 'protocol');
rpc3('notifications/initialized', []);
if (getenv('M3_MCP_401_ONLY') === '1') {
    // No token endpoint in this fixture. Keep the same signed token and change only the site binding.
    tool3('site-health', []);
    ok($g->find_active($grant,$settings) && $g->revoke($grant)
        && !$g->find_active($grant,$settings), 'local_only_revoke');
    denied3($token);
    denied3($token, 'initialize');
    ok(time() < $claims['exp'], 'still_valid_time');
    echo "M3 pure_401_passed\nM3 passed\n";
    exit;
}
$curl=curl_init();
curl_setopt_array($curl,[CURLOPT_COOKIEFILE=>'',CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>5]);
$pw=wp_generate_password(32,false);
wp_set_password($pw,1);
$login=home_url('/wp-login.php');
request3($login);
request3($login,['log'=>'fixture','pwd'=>$pw,'testcookie'=>1]);
ok(curl_getinfo($curl,CURLINFO_HTTP_CODE)===302,'login');
ok((bool)$g->find_active($grant,$settings),'grant_active');
ok(current_user_can('publish_posts')&&current_user_can('edit_post',$id),'capabilities');

$list=rpc3('tools/list',[]);
$prepare=array_values(array_filter($list['tools'],fn($t)=>$t['name']==='wp-auto-publish-prepare'));
ok(isset($prepare[0]['_meta']['ui']['resourceUri']),'ui_descriptor');
$uri=$prepare[0]['_meta']['ui']['resourceUri'];
$widget=rpc3('resources/read',['uri'=>$uri]);
ok(str_contains($widget['contents'][0]['text'],'wp-auto-publish-confirm'),'widget');
function denied3($bearer,$method='tools/call') {
    $ch=curl_init('http://127.0.0.1/?rest_route=/wp-auto/mcp');
    curl_setopt_array($ch,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_HEADER=>true,CURLOPT_TIMEOUT=>6,
        CURLOPT_HTTPHEADER=>array_filter(['Content-Type: application/json','Accept: application/json, text/event-stream',$bearer===null?null:'Authorization: Bearer '.$bearer]),
        CURLOPT_POSTFIELDS=>wp_json_encode(['jsonrpc'=>'2.0','id'=>81,'method'=>$method,'params'=>$method==='tools/call'?['name'=>'wp-auto-site-health','arguments'=>['private'=>'never_echo']]:['clientInfo'=>['name'=>'never_echo']]])]);
    $raw=curl_exec($ch);
    $body=json_decode(substr($raw,curl_getinfo($ch,CURLINFO_HEADER_SIZE)),true);
    $headers=substr($raw,0,curl_getinfo($ch,CURLINFO_HEADER_SIZE));
    if ($bearer===null && !isset($body['result']))echo 'M3 missing_'.(in_array($body['code']??'', ['rest_forbidden','wp_auto_connector_authentication_required'],true)?$body['code']:'other')."\n";
    $label=($bearer===null?'missing':'bearer').($method==='tools/call'?'_call':'_init');
    ok(curl_getinfo($ch,CURLINFO_HTTP_CODE)===401 && stripos($headers,'WWW-Authenticate: Bearer resource_metadata=')!==false
       && str_contains($headers,'scope="mcp:read mcp:publish"') && str_contains($headers,'no-store')
       && (($bearer===null) ? !str_contains($headers,'error=') : str_contains($headers,'error="invalid_token"'))
       && !str_contains($raw,'never_echo') && ($bearer===null || !str_contains($raw,$bearer)), 'challenge_'.$label);
    $challenge=$body['result']['_meta']['mcp/www_authenticate'][0]??'';
    if ($method!=='tools/call'){
        ok(!isset($body['result']),'transport_only');
        return;
    }
    ok(($body['id']??null)===81 && $body['result']['isError']===true
       && str_contains($challenge,'error="invalid_token"') && str_contains($challenge,'error_description=')
       && str_contains($challenge,'scope="mcp:read mcp:publish"') && str_contains($challenge,'resource_metadata=')
       && ($bearer===null || stripos($headers,'WWW-Authenticate: '.$challenge)!==false),'reconnect_error');
}
ok(($prepare[0]['securitySchemes'][0]['scopes']??[])===Publishing::SCOPES,'publish_oauth');
$search=array_values(array_filter($list['tools'],fn($t)=>$t['name']==='wp-auto-posts-search'));
ok(($search[0]['_meta']['securitySchemes'][0]['scopes']??[])===Publishing::SCOPES,'search_oauth');
$filter=new WPAuto\Connector\OAuth\BearerChallenge($settings);
foreach([[403,'rest_forbidden',''],[401,'rest_forbidden','Basic mock'],[401,'rest_other','']] as [$status,$code,$auth]){
    $req=new WP_REST_Request('POST','/wp-auto/mcp');
    $req->set_header('authorization',$auth);
    $req->set_header('content-type','application/json');
    $req->set_body(wp_json_encode(['jsonrpc'=>'2.0','id'=>1,'method'=>'tools/call','params'=>['name'=>'wp-auto-site-health']]));
    $res=$filter->filter(new WP_REST_Response(['code'=>$code],$status),new stdClass(),$req);
    ok($res->get_status()===$status && !isset($res->get_data()['result'])
       && !str_contains($res->get_headers()['WWW-Authenticate']??'','scope='),'no_false_reconnect');
}
denied3(null);
denied3(null,'initialize');
denied3('invalid.mock.token','initialize');
denied3('invalid.mock.token');
denied3($sign(['exp'=>time()-120,'iat'=>time()-420,'nbf'=>time()-420]+$claims));
$confirm=array_values(array_filter($list['tools'],fn($t)=>$t['name']==='wp-auto-publish-confirm'));
ok(($confirm[0]['_meta']['ui']['visibility']??[])===['app'] && $confirm[0]['_meta']['openai/visibility']==='private','ui_only');
function confirm3($r,$proof,$expect=false){
    $result=rpc3('tools/call',['name'=>'wp-auto-publish-confirm','arguments'=>['ref'=>$r['ref'],'proof'=>$proof]]);
    if(!$expect){ok(!empty($result['isError']),'card_denied');return;}
    ok(empty($result['isError']) && !str_contains(wp_json_encode($result),$proof),'card_accept');
}
$tamper=prep3(draft3(),'schedule',['utc'=>time()+3600]);
$wpdb->query($wpdb->prepare("UPDATE {$wpdb->prefix}wp_auto_connector_intents SET payload=JSON_SET(payload,'$.at',%d) WHERE ref=%s",time()+7200,$tamper['ref']));
confirm3($tamper,$cards[$tamper['ref']]['proof']);
ok(status3($tamper)==='pending','changed_schedule_denied');
call3(2,['ref'=>$tamper['ref']]);
$cardPost=draft3();
$card=prep3($cardPost);
$other=prep3(draft3());
$proof=$cards[$card['ref']]['proof'];
ok(status3($card)==='pending' && get_post_status($cardPost)==='draft','preview_only');
confirm3($other,$proof);
confirm3($card,wp_generate_password(48,false));
confirm3($card,$proof,true);
confirm3($card,$proof);
ok(status3($card)==='published' && status3($other)==='pending','card_once');
ok((int)$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $wpdb->postmeta WHERE post_id=%d AND meta_key='m3_count'",$cardPost))===1,'card_single_transition');
call3(2,['ref'=>$other['ref']]);
confirm3($other,$cards[$other['ref']]['proof']);
$changed=draft3();
$test=prep3($changed);
update_post_meta($changed,'rank_math_title','changed');
confirm3($test,$cards[$test['ref']]['proof']);
ok(status3($test)==='paused' && get_post_status($changed)==='draft','card_stale');
$r=prep3($id);
$guest=curl_init($r['review_url'].'&embedded=1');
curl_setopt_array($guest,[CURLOPT_RETURNTRANSFER=>true,CURLOPT_TIMEOUT=>4,CURLOPT_HEADER=>true]);
$page=curl_exec($guest);
ok(str_contains($page,'requestStorageAccess') && !str_contains($page,'name="_wpnonce"')
    && !str_contains($page,'type="password"'),'guest_frame_no_authority');
preg_match('~<script>(.*?)</script>~s',$page,$js);
ok(isset($js[1]) && str_contains($page,"script-src 'sha256-".base64_encode(hash('sha256',$js[1],true))."'"),'guest_script_hash');
curl_setopt($guest,CURLOPT_URL,$r['review_url'].'&m3_prefix_test=1&redirect_to=https://other.example.test/');
curl_exec($guest);
$location=curl_getinfo($guest,CURLINFO_REDIRECT_URL);
parse_str(parse_url($location,PHP_URL_QUERY),$query);
ok(curl_getinfo($guest,CURLINFO_HTTP_CODE)===302 && str_starts_with($location,home_url('/wp-login.php?'))
    && ($query['redirect_to']??'')===str_replace('/wp-admin/','/m3/wp-admin/',$r['review_url']),'subdir_login_return');
curl_setopt($guest,CURLOPT_POSTFIELDS,'choice=approve');
curl_exec($guest);
ok(curl_getinfo($guest,CURLINFO_HTTP_CODE)===403,'guest_post_denied');
call3(2,['ref'=>$r['ref']]);
ok(status3($r)==='cancelled','cancel');
$r=prep3($id);
update_post_meta($id,'rank_math_title','Changed');
request3($r['review_url']);
ok(status3($r)==='paused','stale');
$r=prep3($id);
$r['review_url'].='&embedded=1';
curl_setopt($curl,CURLOPT_HEADER,true);
$old=request3($r['review_url']);
curl_setopt($curl,CURLOPT_HEADER,false);
preg_match('~<style>(.*?)</style>~s',$old,$style);
ok(isset($style[1]) && str_contains($old,"style-src 'sha256-".base64_encode(hash('sha256',$style[1],true))."'")
    && str_contains($old,'frame-ancestors https://chatgpt.com https://*.web-sandbox.oaiusercontent.com')
    && str_contains($old,'Confirm this public change'),'authenticated_frame_form');
preg_match('/name="_wpnonce" value="([^"]+)"/',$old,$matches);
$multi=curl_multi_init();
$handles=[];
for($n=0;$n<2;$n++) {
    $h=curl_copy_handle($curl);
    foreach(curl_getinfo($curl,CURLINFO_COOKIELIST) as $cookie) curl_setopt($h,CURLOPT_COOKIELIST,$cookie);
    curl_setopt($h,CURLOPT_POSTFIELDS,http_build_query(['_wpnonce'=>$matches[1],'choice'=>'approve']));
    curl_multi_add_handle($multi,$h);
    $handles[]=$h;
}
do {
    $rc=curl_multi_exec($multi,$running);
    if($running) curl_multi_select($multi,1);
} while ($running && $rc===CURLM_OK);
foreach($handles as $h) {
    ok(curl_getinfo($h,CURLINFO_HTTP_CODE)===200,'concurrent_response');
    curl_multi_remove_handle($multi,$h);
}
curl_multi_close($multi);
global $wpdb;
ok((int)$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $wpdb->postmeta WHERE post_id=%d AND meta_key='m3_count'",$id))===1,'single_effect');
clean_post_cache($id);
ok(status3($r)==='published' && get_post_status($id)==='publish','publish');
preg_match('/name="_wpnonce" value="([^"]+)"/',$old,$matches);
request3($r['review_url'],['_wpnonce'=>$matches[1],'choice'=>'approve']);
ok(status3($r)==='published','replay');
$r=prep3($id,'update',['title'=>'Revised','content'=>'Second']);
ok(get_post_status($id)==='publish'&&get_post_field('post_title',$id)==='Demo','original');
review3($r);
clean_post_cache($id);
ok(status3($r)==='published'&&get_post_field('post_title',$id)==='Revised'&&get_post_field('post_content',$id)==='Second','update');
$r=prep3($id,'update',['title'=>'M3 rollback','content'=>'Should not persist']);
review3($r);
clean_post_cache($id);
ok(status3($r)==='unknown'&&get_post_status($id)==='publish'&&get_post_field('post_title',$id)==='Revised'&&get_post_field('post_content',$id)==='Second','conflict_rollback');
$late=draft3();
wp_update_post(['ID'=>$late,'post_title'=>'M3 delayed']);
$r=prep3($late);
$html=request3($r['review_url']);
preg_match('/name="_wpnonce" value="([^"]+)"/',$html,$matches);
curl_setopt($curl,CURLOPT_TIMEOUT_MS,700);
request3($r['review_url'],['_wpnonce'=>$matches[1],'choice'=>'approve']);
ok(curl_errno($curl)===CURLE_OPERATION_TIMEDOUT,'response_timeout');
curl_setopt($curl,CURLOPT_TIMEOUT,5);
ok(status3($r)==='published','timeout_readback');
ok((int)$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $wpdb->postmeta WHERE post_id=%d AND meta_key='m3_count'",$late))===1,'timeout_once');
$expired=prep3(draft3());
$tbl=$wpdb->prefix.'wp_auto_connector_intents';
$wpdb->query($wpdb->prepare("UPDATE $tbl SET payload=JSON_SET(payload,'$.expires',0) WHERE ref=%s",$expired['ref']));
confirm3($expired,$cards[$expired['ref']]['proof']);
$expiredHtml=request3($expired['review_url'].'&embedded=1');
ok(str_contains($expiredHtml,'<h1>expired</h1>') && !str_contains($expiredHtml,'value="approve"'),'expired_form_denied');
$zonePost=draft3();
$zoneAt=time()+5;
$zoneJob=prep3($zonePost,'schedule',['utc'=>$zoneAt]);
review3($zoneJob);
ok(status3($zoneJob)==='scheduled','zone_before_change');
$a=draft3();$b=draft3();$c=draft3();$d=draft3();
update_option('timezone_string','Asia/Shanghai');
sleep(max(0,$zoneAt-time()+1));
do_action('wp_auto_connector_publish_due',$zoneJob['ref']);
ok(status3($zoneJob)==='paused' && get_post_status($zonePost)==='draft','zone_changed_paused');
$at=time()+12;
foreach([$a,$b,$d] as $post) {
    $jobs[$post]=prep3($post,'schedule',['utc'=>$at]);
    $preview=request3($jobs[$post]['review_url'].'&embedded=1');
    ok(str_contains($preview,'Asia/Shanghai') && str_contains($preview,gmdate('Y-m-d\\TH:i:s',$at+28800).'+08:00'),'schedule_zone');
    if($post===$a) confirm3($jobs[$post],$cards[$jobs[$post]['ref']]['proof'],true);
    else review3($jobs[$post]);
    ok(status3($jobs[$post])==='scheduled','schedule');
}
do_action('wp_auto_connector_publish_due',$jobs[$a]['ref']);
clean_post_cache($a);
ok(time()<$at && get_post_status($a)==='draft','no_early_dispatch');
$r=prep3($c);
wp_update_post(['ID'=>$b,'post_title'=>'Mismatch']);
ok(status3($jobs[$b])==='paused','early_pause');
$g->revoke($grant);
review3($jobs[$d],'cancel');
ok($wpdb->get_var($wpdb->prepare("SELECT state FROM {$wpdb->prefix}wp_auto_connector_intents WHERE ref=%s",$jobs[$d]['ref']))==='cancelled','owner_cancel_disconnected');
denied3($token);
request3($r['review_url']);
ok(curl_getinfo($curl,CURLINFO_HTTP_CODE)===403,'revoked');
sleep(max(0,$at-time()+1));
request3(home_url('/wp-cron.php'));
for ($i=0;$i<50;$i++) {
    clean_post_cache($a);
    if(get_post_status($a)==='publish') break;
    usleep(100000);
}
ok(get_post_status($a)==='publish','cron_dispatch');
foreach([$a,$b] as $post) {
    do_action('wp_auto_connector_publish_due',$jobs[$post]['ref']);
    do_action('wp_auto_connector_publish_due',$jobs[$post]['ref']);
}
clean_post_cache($a);clean_post_cache($b);
ok(get_post_status($a)==='publish','due_after_disconnect');
ok(get_post_status($d)==='draft'&&get_post_status($b)==='draft'&&get_post_status($c)==='draft','changed_paused');
ok((int)$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $wpdb->postmeta WHERE post_id=%d AND meta_key='m3_count'",$a))===1,'cron_single_effect');
echo "M3 passed\n";
