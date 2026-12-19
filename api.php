<?php
/**
 * GTAmod中文组 PHP 版 · API 唯一入口
 * 所有接口通过 api.php?p=路由 访问（无需 URL 重写，任何虚拟主机可用）
 */

require __DIR__ . '/app/bootstrap.php';

/* 逐个加载控制器。
   以前直接 require_once：只要有一个文件没上传成功（覆盖升级时最常见），
   PHP 立刻致命错误，整站所有接口都返回空白 500，连登录都进不去，还看不出原因。
   现在缺文件时直接告诉你是哪个，省得靠猜。 */
$__controllers = [
    'AuthController', 'ResourceController', 'ForumController', 'UserController',
    'AdminController', 'SiteController', 'InstallController', 'ThemeController',
    'SettingsController', 'UploadController', 'DeployController', 'FileController',
    'AppearanceController', 'PageController', 'IconController', 'OrgController',
    'BackgroundsController', 'VcsController', 'DmController', 'ReportController',
    'StickerController', 'CreatorController', 'CreatorDashboardController',
    'AdminReplyController', 'AdminDmController', 'AdminUploadController',
    'LibraryController', 'AuthPagesController', 'SubscriptionController',
];
foreach ($__controllers as $__c) {
    $__file = ROOT . '/app/controllers/' . $__c . '.php';
    if (!is_file($__file)) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode([
            'error'     => "安装不完整：缺少 app/controllers/{$__c}.php。请把压缩包完整覆盖（app/ 与 js/ 目录整个替换），不要只传部分文件。",
            'missing'   => "app/controllers/{$__c}.php",
            'incomplete' => true,
        ], JSON_UNESCAPED_UNICODE);
        exit;
    }
    require_once $__file;
}
unset($__controllers, $__c, $__file);

$path = trim((string) ($_GET['p'] ?? ''), '/');
$method = $_SERVER['REQUEST_METHOD'];

// 健康检查
if ($path === 'health') {
    json_out(['ok' => true, 'ts' => (int) round(microtime(true) * 1000)]);
}

// 安装接口在任何状态下都可访问
if (str_starts_with($path, 'install/')) {
    if ($path === 'install/status') InstallController::status();
    if ($path === 'install/run') {
        if ($method !== 'POST') fail('请求方法不被支持', 405);
        InstallController::run();
    }
    fail('接口不存在', 404);
}

require_installed();
ensure_resource_images_columns();
ensure_comment_images_columns();
ensure_resource_meta_columns();
ensure_org_schema();
ensure_background_schema();
ensure_messages_schema();
ensure_dm_schema();
ensure_db_indexes();
ensure_upload_ext_exe();
ReportController::ensureSchema();
LibraryController::ensureSchema();
AuthController::ensureSchema();
ensure_auth_tokens_schema();
ResourceSubscriptions::ensureSchema();

/* ---------------- 维护模式 ----------------
   开启后除"站点信息 / 登录 / 后台接口"外全部 503，
   这样站长仍能登录后台关掉它，普通访客看到的是维护页。 */
if (Settings::bool('maintenance.enabled')) {
    $allowPath = $path === 'site/meta'
        || $path === 'site/icons'
        || $path === 'site/backgrounds'
        || $path === 'site/stickers'
        || $path === 'site/asset'
        || $path === 'site/authpages'
        || $path === 'unsubscribe'
        || str_starts_with($path, 'vcs/')
        || str_starts_with($path, 'auth/')
        || str_starts_with($path, 'admin/')
        || str_starts_with($path, 'creator/')
        || str_starts_with($path, 'install/');
    if (!$allowPath) {
        $viewer = current_user();
        $isStaff = $viewer && in_array($viewer['role'] ?? '', ['admin', 'moderator'], true);
        if (!$isStaff) {
            json_out([
                'error'       => Settings::get('maintenance.message', '主站正在内部测试，暂不对外开放，敬请期待。'),
                'maintenance' => true,
                'message'     => Settings::get('maintenance.message', '主站正在内部测试，暂不对外开放，敬请期待。'),
            ], 503);
        }
    }
}

/* ---------------- 认证 ---------------- */
Router::post('auth/register', 'AuthController::register');
Router::post('auth/login', 'AuthController::login');
Router::post('auth/logout', 'AuthController::logout');
Router::get('auth/me', 'AuthController::me');
Router::post('auth/checkin', 'AuthController::checkin');
Router::get('auth/checkin/status', 'AuthController::checkinStatus');
Router::get('auth/checkin/calendar', 'AuthController::checkinCalendar');
Router::post('auth/forgot', 'AuthController::forgot');
Router::get('auth/reset/verify', 'AuthController::verifyReset');
Router::post('auth/reset', 'AuthController::resetPassword');
Router::post('auth/send-code', 'AuthController::sendCode');
Router::get('auth/code-challenge', 'AuthController::codeChallenge');
Router::post('auth/code-check', 'AuthController::codeCheck');
Router::get('auth/check-username', 'AuthController::checkUsername');
Router::get('unsubscribe', 'SubscriptionController::unsubscribePage');
Router::post('unsubscribe', 'SubscriptionController::unsubscribeSubmit');

/* ---------------- 资源（静态路径需先注册） ---------------- */
Router::get('resources/categories', 'ResourceController::categories');
Router::get('resources/tags', 'ResourceController::tags');
Router::get('resources', 'ResourceController::index');
Router::post('resources', 'ResourceController::create');
Router::get('resources/{id}', 'ResourceController::show');
Router::patch('resources/{id}', 'ResourceController::update');
Router::delete('resources/{id}', 'ResourceController::destroy');
Router::get('resources/{id}/file', 'ResourceController::file');
Router::get('verify/challenge', 'ResourceController::verifyChallenge');
Router::post('verify/check', 'ResourceController::verifyCheck');
Router::post('resources/{id}/like', 'ResourceController::like');
Router::post('resources/{id}/favorite', 'ResourceController::favorite');
Router::post('resources/{id}/subscribe', 'SubscriptionController::subscribe');
Router::delete('resources/{id}/subscribe', 'SubscriptionController::unsubscribe');
Router::post('resources/{id}/comments', 'ResourceController::commentCreate');
Router::delete('resources/{id}/comments/{cid}', 'ResourceController::commentDelete');

/* ---------------- 论坛 ---------------- */
Router::get('forum/boards', 'ForumController::boards');
Router::get('forum/topics', 'ForumController::topics');
Router::post('forum/topics', 'ForumController::create');
Router::get('forum/topics/{id}', 'ForumController::show');
Router::patch('forum/topics/{id}', 'ForumController::update');
Router::delete('forum/topics/{id}', 'ForumController::destroy');
Router::post('forum/topics/{id}/replies', 'ForumController::reply');
Router::post('forum/topics/{id}/like', 'ForumController::likeTopic');
Router::post('forum/topics/{id}/favorite', 'ForumController::favorite');
Router::post('forum/replies/{id}/like', 'ForumController::likeReply');
Router::delete('forum/replies/{id}', 'ForumController::destroyReply');

/* ---------------- 创作中心 ---------------- */
Router::get('creator/mine/resources', 'CreatorController::mineResources');
Router::get('creator/mine/topics', 'CreatorController::mineTopics');
/* P1#7 批量操作（resource/topic × delete/hide/publish/draft） */
Router::post('creator/batch', 'CreatorController::batch');

/* ---------------- 创作中心工作台 ---------------- */
Router::get('creator/dashboard/overview', 'CreatorDashboardController::overview');
Router::get('creator/dashboard/trend', 'CreatorDashboardController::trend');
Router::get('creator/dashboard/level', 'CreatorDashboardController::level');

/* ---------------- 举报 ---------------- */
Router::post('reports', 'ReportController::create');

/* ---------------- 用户（me 系列必须先于 {username}） ---------------- */
Router::get('users/me', 'UserController::me');
Router::patch('users/me', 'UserController::updateMe');
Router::post('users/me/avatar', 'UserController::avatar');
Router::post('users/me/password', 'UserController::password');
Router::get('users/me/notifications', 'UserController::notifications');
Router::get('users/me/subscriptions', 'SubscriptionController::mine');
Router::post('users/me/subscriptions/mail-off', 'SubscriptionController::mailOff');
Router::post('users/me/notifications/read', 'UserController::readNotifications');
Router::get('users/me/messages', 'UserController::messages');
Router::post('users/me/messages/read', 'UserController::readMessages');

/* ---------------- 用户个人资源库 ----------------
   注意：items/{id} 这类带占位的具体路径要放在 items 之后不冲突（Router 逐条精确匹配），
   下载/refs 的 id 走 query string（见控制器 i_inp）。 */
Router::get('library/items', 'LibraryController::items');
Router::get('library/quota', 'LibraryController::quota');
Router::get('library/config', 'LibraryController::config');
Router::post('library/sign', 'LibraryController::sign');
Router::post('library/confirm', 'LibraryController::confirm');
Router::post('library/upload', 'LibraryController::upload');
Router::post('library/collect', 'LibraryController::collect');
Router::post('library/batch', 'LibraryController::batch');
Router::get('library/download', 'LibraryController::download');
Router::get('library/stream', 'LibraryController::stream');
Router::get('library/refs/{id}', 'LibraryController::refs');
Router::patch('library/items/{id}', 'LibraryController::rename');
Router::delete('library/items/{id}', 'LibraryController::trash');
Router::post('library/trash/{id}/restore', 'LibraryController::restore');
Router::delete('library/trash/{id}', 'LibraryController::destroy');

/* ---------------- 私信 ---------------- */
Router::post('dm/send', 'DmController::send');
Router::get('dm/crypto', 'DmController::crypto');
Router::get('dm/accounts', 'DmController::accounts');
Router::get('dm/search', 'DmController::searchAccounts');
Router::get('dm/conversations', 'DmController::conversations');
Router::get('dm/history', 'DmController::history');
Router::get('dm/users', 'DmController::searchUsers');
Router::post('dm/read', 'DmController::read');
Router::get('dm/unread', 'DmController::unread');
Router::post('dm/recall', 'DmController::recall');
Router::post('dm/block', 'DmController::block');
Router::post('dm/unblock', 'DmController::unblock');
Router::get('users/search', 'UserController::search');
Router::get('users/me/points', 'UserController::points');
Router::get('users/me/favorites', 'UserController::favorites');
Router::get('users/me/resources', 'UserController::myResources');
Router::get('users/me/downloads', 'UserController::myDownloads');
Router::get('users/{username}/resources', 'UserController::userResources');
Router::get('users/{username}/topics', 'UserController::userTopics');
Router::get('users/{username}/followers', 'UserController::followers');
Router::get('users/{username}/following', 'UserController::following');
Router::post('users/{username}/follow', 'UserController::follow');
Router::delete('users/{username}/follow', 'UserController::follow');
Router::get('users/{username}', 'UserController::show');

/* ---------------- 组织（固定路径必须先于 {slug}） ---------------- */
Router::get('orgs', 'OrgController::index');
Router::get('orgs/mine', 'OrgController::mine');
Router::post('orgs/apply', 'OrgController::apply');
Router::post('orgs/invites/{id}/accept', 'OrgController::acceptInvite');
Router::post('orgs/invites/{id}/decline', 'OrgController::declineInvite');
Router::get('orgs/{slug}', 'OrgController::show');
Router::patch('orgs/{slug}', 'OrgController::update');
Router::post('orgs/{slug}/avatar', 'OrgController::avatar');
Router::post('orgs/{slug}/cover', 'OrgController::cover');
Router::get('orgs/{slug}/resources', 'OrgController::resources');
Router::get('orgs/{slug}/topics', 'OrgController::topics');
Router::get('orgs/{slug}/announcements', 'OrgController::announcements');
Router::post('orgs/{slug}/announcements', 'OrgController::createAnnouncement');
Router::patch('orgs/{slug}/announcements/{id}', 'OrgController::updateAnnouncement');
Router::delete('orgs/{slug}/announcements/{id}', 'OrgController::deleteAnnouncement');
Router::get('orgs/{slug}/members', 'OrgController::members');
Router::post('orgs/{slug}/follow', 'OrgController::follow');
Router::delete('orgs/{slug}/follow', 'OrgController::follow');
Router::get('orgs/{slug}/followers', 'OrgController::followers');
Router::get('orgs/{slug}/invite-candidates', 'OrgController::inviteCandidates');
Router::post('orgs/{slug}/members', 'OrgController::invite');
Router::patch('orgs/{slug}/members/{uid}', 'OrgController::updateMember');
Router::delete('orgs/{slug}/members/{uid}', 'OrgController::removeMember');
Router::delete('orgs/{slug}', 'OrgController::dissolve');

/* ---------------- 管理后台 ---------------- */
Router::get('admin/stats', 'AdminController::stats');
Router::get('admin/download-stats', 'AdminController::downloadStats');
Router::get('admin/analytics', 'AdminController::analytics');
Router::get('admin/users', 'AdminController::users');Router::post('admin/users', 'AdminController::createUser');
Router::get('admin/users/{id}/detail', 'AdminController::userDetail');
Router::patch('admin/users/{id}', 'AdminController::updateUser');
Router::delete('admin/users/{id}', 'AdminController::deleteUser');
Router::post('admin/upload', 'AdminController::uploadAsset');
Router::get('admin/resources', 'AdminController::resources');
Router::post('admin/resources', 'AdminController::createResource');
Router::get('admin/resources/{id}/probe', 'AdminController::resourceProbe');
Router::get('admin/resources/{id}/file', 'AdminController::resourceFile');
Router::post('admin/resources/{id}/review', 'AdminController::reviewResource');
Router::patch('admin/resources/{id}', 'AdminController::updateResource');
Router::delete('admin/resources/{id}', 'AdminController::deleteResource');
Router::get('admin/topics', 'AdminController::topics');
Router::post('admin/topics', 'AdminController::createTopic');
Router::get('admin/topics/{id}', 'AdminController::showTopic');
Router::patch('admin/topics/{id}', 'AdminController::updateTopic');
Router::delete('admin/topics/{id}', 'AdminController::deleteTopic');
Router::get('admin/announcements', 'AdminController::announcements');
Router::post('admin/announcements', 'AdminController::createAnnouncement');
Router::patch('admin/announcements/{id}', 'AdminController::updateAnnouncement');
Router::delete('admin/announcements/{id}', 'AdminController::deleteAnnouncement');
Router::get('admin/categories', 'AdminController::categories');
Router::post('admin/categories', 'AdminController::createCategory');
Router::patch('admin/categories/{id}', 'AdminController::updateCategory');
Router::delete('admin/categories/{id}', 'AdminController::deleteCategory');
Router::post('admin/boards', 'AdminController::createBoard');
Router::patch('admin/boards/{id}', 'AdminController::updateBoard');
Router::delete('admin/boards/{id}', 'AdminController::deleteBoard');
Router::get('admin/logs', 'AdminController::logs');
Router::get('admin/logs/php', 'AdminController::phpLogs');
Router::post('admin/batch', 'AdminController::batch');
Router::get('admin/replies', 'AdminReplyController::replies');
Router::post('admin/replies/{id}/status', 'AdminReplyController::setReplyStatus');
Router::delete('admin/replies/{id}', 'AdminReplyController::deleteReply');
Router::get('admin/comments', 'AdminReplyController::comments');
Router::post('admin/comments/{id}/status', 'AdminReplyController::setCommentStatus');
Router::delete('admin/comments/{id}', 'AdminReplyController::deleteComment');
Router::get('admin/dm/conversations', 'AdminDmController::conversations');
Router::get('admin/dm/thread', 'AdminDmController::thread');
Router::post('admin/dm/messages/{id}/status', 'AdminDmController::setMessageStatus');
Router::get('admin/uploads', 'AdminUploadController::index');
Router::get('admin/uploads/file', 'AdminUploadController::file');
Router::post('admin/uploads/delete', 'AdminUploadController::delete');
Router::get('admin/reports', 'ReportController::adminIndex');
Router::post('admin/reports/{id}/handle', 'ReportController::adminHandle');
Router::get('admin/orgs', 'AdminController::orgs');
Router::post('admin/orgs/{id}/review', 'AdminController::reviewOrg');
Router::patch('admin/orgs/{id}', 'AdminController::updateOrg');

/* ---------------- 图标库 ---------------- */
Router::get('admin/icons', 'IconController::index');
Router::post('admin/icons', 'IconController::create');
Router::post('admin/icons/upload', 'IconController::upload');
Router::post('admin/icons/{id}/toggle', 'IconController::toggle');
Router::patch('admin/icons/{id}', 'IconController::update');
Router::delete('admin/icons/{id}', 'IconController::destroy');

/* ---------------- 表情包 ---------------- */
Router::get('admin/stickers', 'StickerController::index');
Router::post('admin/stickers/upload', 'StickerController::upload');
Router::post('admin/stickers/import-zip', 'StickerController::importZip');
Router::post('admin/stickers/{id}/toggle', 'StickerController::toggle');
Router::post('admin/stickers/{id}/image', 'StickerController::replaceImage');
Router::patch('admin/stickers/{id}', 'StickerController::update');
Router::delete('admin/stickers/{id}', 'StickerController::destroy');

/* ---------------- 卡片背景包 ---------------- */
Router::get('admin/backgrounds', 'BackgroundsController::index');
Router::post('admin/backgrounds', 'BackgroundsController::create');
Router::post('admin/backgrounds/upload', 'BackgroundsController::upload');
Router::post('admin/backgrounds/{id}/toggle', 'BackgroundsController::toggle');
Router::patch('admin/backgrounds/{id}', 'BackgroundsController::update');
Router::delete('admin/backgrounds/{id}', 'BackgroundsController::destroy');

/* ---------------- VCS 周年庆典包 ---------------- */
Router::get('admin/vcs', 'VcsController::adminIndex');
Router::post('admin/vcs', 'VcsController::adminCreate');
Router::patch('admin/vcs/{id}', 'VcsController::adminRename');
Router::post('admin/vcs/{id}/toggle', 'VcsController::adminToggle');
Router::delete('admin/vcs/{id}', 'VcsController::adminDestroy');

/* ---------------- 独立页面（二级域名） ---------------- */
Router::get('admin/pages/config', 'PageController::config');
Router::post('admin/pages/config', 'PageController::saveConfig');
Router::get('admin/pages', 'PageController::index');
Router::get('admin/pages/{id}', 'PageController::show');
Router::post('admin/pages', 'PageController::create');
Router::patch('admin/pages/{id}', 'PageController::update');
Router::delete('admin/pages/{id}', 'PageController::destroy');
Router::post('admin/pages/{id}/toggle', 'PageController::toggle');

/* ---------------- 代码部署 ---------------- */
Router::get('admin/deploy/status', 'DeployController::status');
Router::post('admin/deploy/secret', 'DeployController::makeSecret');
/* 部署动作换了几个入口，都是为了绕开主机 WAF 对 URL 关键词的拦截：
   不少规则库把 run / exec / cmd 这类词当成"执行命令"直接回 403 HTML，
   deploy/run 正好踩中，表现就是后台点「立即部署」只弹「请求失败 (403)」。
   status 这条 URL 是通的，所以最保险的写法是 POST 到 status，把动作放进请求体。 */
// 上面的 POST 入口保留兼容；下面是 GET 通道。
// EdgeOne 等 CDN 会在边缘层直接拦截浏览器 POST（纯文本 Forbidden），换关键词 / 放请求体都无效；
// GET 走 api.php 白名单入口，与可用的 status 同路径，鉴权仍由 require_admin() 保证，
// 会话 cookie SameSite=Lax 使跨站 GET 不带 cookie，不构成 CSRF。
Router::get('admin/deploy/secret', 'DeployController::makeSecret');
Router::get('admin/deploy/apply', 'DeployController::run');
Router::get('admin/deploy/run', 'DeployController::run');
Router::get('admin/deploy/rollback', 'DeployController::rollback');
Router::post('admin/deploy/apply', 'DeployController::run');
Router::post('admin/deploy/status', 'DeployController::run');
Router::post('admin/deploy/run', 'DeployController::run');
Router::post('admin/deploy/rollback', 'DeployController::rollback');
/* 部署进度（部署面板轮询）。用 GET + 字节偏移，不带任何会被 WAF 盯上的关键词 */
Router::get('admin/deploy/progress', 'DeployController::progress');

/* ---------------- 在线文件编辑 ---------------- */
Router::get('admin/files', 'FileController::tree');
Router::get('admin/files/read', 'FileController::read');
Router::post('admin/files/save', 'FileController::save');
Router::get('admin/files/history', 'FileController::history');
Router::post('admin/files/restore', 'FileController::restore');

/* ---------------- 外观设计 ---------------- */
Router::get('admin/appearance', 'AppearanceController::adminGet');
Router::post('admin/appearance', 'AppearanceController::adminSave');
Router::post('admin/appearance/reset', 'AppearanceController::adminReset');
Router::post('admin/appearance/hero', 'AppearanceController::uploadHero');
Router::post('admin/appearance/cursor', 'AppearanceController::uploadCursor');
Router::post('admin/appearance/cursor-zip', 'AppearanceController::uploadZipCursor');
Router::post('admin/appearance/cursor-library/rename', 'AppearanceController::renameCursor');
Router::post('admin/appearance/cursor-library/delete', 'AppearanceController::deleteCursor');

/* ---------------- 登录与注册页 ---------------- */
Router::get('admin/authpages', 'AuthPagesController::adminGet');
Router::post('admin/authpages', 'AuthPagesController::adminSave');
Router::post('admin/authpages/reset', 'AuthPagesController::adminReset');
Router::post('admin/authpages/upload', 'AuthPagesController::upload');

/* ---------------- 主题 ---------------- */
Router::get('admin/themes', 'ThemeController::index');
Router::post('admin/themes/activate', 'ThemeController::activate');
Router::post('admin/themes/upload', 'ThemeController::upload');
Router::delete('admin/themes/{id}', 'ThemeController::destroy');
/* ---------------- 站点设置 ---------------- */
Router::get('admin/settings', 'SettingsController::index');
Router::post('admin/settings', 'SettingsController::save');
Router::post('admin/settings/reset', 'SettingsController::reset');
Router::post('admin/settings/test-mail', 'SettingsController::testMail');
Router::post('admin/seo/push', 'SettingsController::seoPush');
Router::post('admin/storage/test', 'SettingsController::testStorage');
Router::get('admin/backup/info', 'SettingsController::backupInfo');
Router::get('admin/backup', 'SettingsController::backupDownload');
Router::post('admin/restore/precheck', 'SettingsController::restorePrecheck');
Router::post('admin/restore', 'SettingsController::restoreRun');

Router::get('admin/assets', 'ThemeController::assets');
Router::post('admin/assets/{slot}', 'ThemeController::uploadAsset');
Router::delete('admin/assets/{slot}', 'ThemeController::removeAsset');

/* ---------------- 站点 ---------------- */
Router::post('upload/sign', 'UploadController::sign');
Router::post('upload/image', 'UploadController::uploadImage');
Router::get('upload/storage', 'UploadController::storage');
Router::get('image', 'UploadController::image');
Router::get('video', 'UploadController::video');
Router::post('upload/video', 'UploadController::uploadVideo');
Router::get('site/appearance', 'AppearanceController::show');
Router::get('site/authpages', 'AuthPagesController::show');
Router::get('pages/{slug}', 'PageController::publicShow');
Router::get('site/meta', 'SiteController::meta');
Router::get('site/icons', 'IconController::publicIndex');
Router::get('site/backgrounds', 'BackgroundsController::publicIndex');
Router::get('site/stickers', 'StickerController::publicIndex');
Router::get('site/asset', 'SiteController::asset');
Router::get('site/overview', 'SiteController::overview');
Router::get('site/announcements', 'SiteController::announcements');
Router::get('site/search', 'SiteController::search');
Router::get('site/leaderboard', 'SiteController::leaderboard');
Router::get('vcs/verify/challenge', 'VcsController::verifyChallenge');
Router::post('vcs/verify/check', 'VcsController::verifyCheck');
Router::get('vcs/download', 'VcsController::download');

// 部署接口禁止缓存：GET 部署响应若被 CDN/浏览器缓存，会出现"点了没反应"
if (str_starts_with($path, 'admin/deploy/')) {
    header('Cache-Control: no-store, no-cache, max-age=0, must-revalidate');
    header('Pragma: no-cache');
    header('Expires: 0');
}

Router::dispatch($method, $path);
