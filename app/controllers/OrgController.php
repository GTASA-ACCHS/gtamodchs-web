<?php
/**
 * 组织账号接口
 * · 公开：组织目录、组织主页、成员与合作内容
 * · 登录：申请创建、接受/拒绝邀请、以组织名义发布（发布在资源/论坛接口里校验）
 * · 管理：组织资料、头像封面、成员邀请与任免（负责人 / 管理员）
 */
class OrgController
{
    /* ---------------- 公共读取 ---------------- */

    /** 组织目录 */
    public static function index(array $p): void
    {
        Orgs::ensureSchema();
        [$page, $size, $offset] = page_params(12, 48);
        $q = s_inp('q', 60);
        $kind = s_inp('kind', 20);
        $sort = s_inp('sort', 20) ?: 'newest';

        $where = ["o.status = 'active'"];
        $params = [];
        if ($q !== '') {
            $where[] = '(o.name LIKE ? OR o.intro LIKE ? OR o.tags LIKE ?)';
            $like = '%' . $q . '%';
            array_push($params, $like, $like, $like);
        }
        if ($kind !== '' && isset(Orgs::KINDS[$kind])) {
            $where[] = 'o.kind = ?';
            $params[] = $kind;
        }
        $whereSql = implode(' AND ', $where);

        $orderBy = match ($sort) {
            'members'   => 'member_count DESC, o.id DESC',
            'resources' => 'resource_count DESC, o.id DESC',
            default     => 'o.id DESC',
        };

        $total = (int) DB::val("SELECT COUNT(*) FROM orgs o WHERE $whereSql", $params);
        $rows = DB::all(
            "SELECT o.*,
                    (SELECT COUNT(*) FROM org_members m WHERE m.org_id = o.id AND m.status = 'active') AS member_count,
                    (SELECT COUNT(*) FROM resources r WHERE r.org_id = o.id AND r.status = 'approved') AS resource_count,
                    (SELECT COUNT(*) FROM topics t WHERE t.org_id = o.id AND t.status = 'published') AS topic_count
             FROM orgs o WHERE $whereSql ORDER BY $orderBy LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            $params
        );

        $owners = [];
        $items = [];
        foreach ($rows as $r) {
            $oid = (int) $r['owner_id'];
            if (!isset($owners[$oid])) {
                $owners[$oid] = DB::one('SELECT id, username, avatar FROM users WHERE id = ?', [$oid]) ?: null;
            }
            $item = Orgs::map($r, $owners[$oid]);
            $item['stats'] = [
                'members'   => (int) $r['member_count'],
                'resources' => (int) $r['resource_count'],
                'topics'    => (int) $r['topic_count'],
            ];
            $items[] = $item;
        }

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'kinds'    => array_map(fn($k, $v) => ['value' => $k, 'label' => $v], array_keys(Orgs::KINDS), array_values(Orgs::KINDS)),
        ]);
    }

    /** 组织主页 */
    public static function show(array $p): void
    {
        Orgs::ensureSchema();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        $me = current_user();
        $isStaff = $me && $me['role'] === 'admin';
        $role = $me ? Orgs::roleOf((int) $org['id'], (int) $me['id']) : null;

        if ($org['status'] !== 'active' && !$isStaff && !in_array($role, ['owner', 'admin', 'editor'], true)) {
            fail('组织不存在，或尚未通过审核', 404);
        }

        $members = Orgs::members((int) $org['id']);
        // 概览先给核心成员，完整名单由 /members 拿
        $core = array_slice($members, 0, 8);
        $stats = Orgs::stats((int) $org['id']);
        $stats['followers'] = Orgs::followerCount((int) $org['id']);

        json_out([
            'org'     => Orgs::map($org),
            'stats'   => $stats,
            'members' => $core,
            'viewer'  => [
                'role'       => $role,
                'roleLabel'  => $role ? Orgs::roleLabel($role) : null,
                'canManage'  => Orgs::canManage($me, (int) $org['id']),
                'canPublish' => $role !== null && $org['status'] === 'active',
                'canAnnounce' => $org['status'] === 'active' && Orgs::canAnnounce($me, (int) $org['id']),
                'isOwner'    => $role === 'owner',
                'isEditor'   => $role === 'editor',
                'isStaff'    => (bool) $isStaff,
                'isMember'   => $role !== null,
                // 只有组织自己的负责人/管理员能进组织私信收件箱；站内 admin 不默认具备此身份
                'canInbox'   => in_array($role, ['owner', 'admin'], true),
                'isFollowing' => $me ? Orgs::isFollowing((int) $me['id'], (int) $org['id']) : false,
            ],
        ]);
    }

    /* ---------------- 关注组织（幂等 POST / DELETE） ---------------- */

    public static function follow(array $p): void
    {
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        $uid = (int) $me['id'];
        $oid = (int) $org['id'];
        $want = ($_SERVER['REQUEST_METHOD'] ?? 'POST') !== 'DELETE';

        // 与个人账号关注保持同一口径：不可用账号 403、自己/自己所在主体 400、重复操作幂等
        if (($org['status'] ?? '') !== 'active') fail('该账号当前不可关注', 403);
        if (Orgs::roleOf($oid, $uid) !== null) fail('不能关注自己所在的组织', 400);

        $existed = Orgs::isFollowing($uid, $oid);
        if ($want) {
            if (!$existed) {
                Orgs::follow($uid, $oid);
                audit_log('org.follow', 'org:' . $oid, $me['username']);
            }
        } elseif ($existed) {
            Orgs::unfollow($uid, $oid);
            audit_log('org.unfollow', 'org:' . $oid, $me['username']);
        }

        json_out([
            'ok'             => true,
            'type'           => 'org',
            'following'      => $want,
            'followers'      => Orgs::followerCount($oid),
            'followingCount' => 0,
        ]);
    }

    /** 组织粉丝列表（与个人粉丝列表同结构，仅含用户账号） */
    public static function followers(array $p): void
    {
        Orgs::ensureSchema();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (($org['status'] ?? '') !== 'active') fail('组织不存在，或尚未通过审核', 404);

        [$page, $size, $offset] = page_params(24, 60);
        $total = Orgs::followerCount((int) $org['id']);
        json_out([
            'items'    => Orgs::followerList((int) $org['id'], $size, $offset),
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
            'type'     => 'org',
        ]);
    }

    /** 组织发布的资源 */
    public static function resources(array $p): void
    {
        Orgs::ensureSchema();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        $me = current_user();
        $role = $me ? Orgs::roleOf((int) $org['id'], (int) $me['id']) : null;
        $visible = $org['status'] === 'active' || ($me && $me['role'] === 'admin') || $role !== null;
        if (!$visible) fail('组织不存在，或尚未通过审核', 404);

        [$page, $size, $offset] = page_params(12, 36);
        $statusSql = $visible && $org['status'] !== 'active' ? '1 = 1' : "r.status = 'approved'";

        $total = (int) DB::val("SELECT COUNT(*) FROM resources r WHERE r.org_id = ? AND $statusSql", [(int) $org['id']]);
        $rows = DB::all(
            "SELECT r.*, u.username AS author_username, u.avatar AS author_avatar, u.role AS author_role,
                    u.points AS author_points, u.signature AS author_signature,
                    o.name AS org_name, o.slug AS org_slug, o.avatar AS org_avatar, o.color AS org_color, o.kind AS org_kind,
                    c.name AS cat_name, c.slug AS cat_slug, c.icon AS cat_icon, c.color AS cat_color
             FROM resources r
             LEFT JOIN users u ON u.id = r.user_id
             LEFT JOIN orgs o ON o.id = r.org_id
             JOIN resource_categories c ON c.id = r.category_id
             WHERE r.org_id = ? AND $statusSql
             ORDER BY r.id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [(int) $org['id']]
        );

        $items = [];
        foreach ($rows as $r) $items[] = ResourceController::map($r, $me);

        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    /** 组织发布的主题 */
    public static function topics(array $p): void
    {
        Orgs::ensureSchema();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        $me = current_user();
        $role = $me ? Orgs::roleOf((int) $org['id'], (int) $me['id']) : null;
        $visible = $org['status'] === 'active' || ($me && $me['role'] === 'admin') || $role !== null;
        if (!$visible) fail('组织不存在，或尚未通过审核', 404);

        [$page, $size, $offset] = page_params(15, 40);
        $statusSql = $org['status'] === 'active' ? "t.status = 'published'" : "t.status <> 'deleted'";

        $total = (int) DB::val("SELECT COUNT(*) FROM topics t WHERE t.org_id = ? AND $statusSql", [(int) $org['id']]);
        $rows = DB::all(
            "SELECT t.*, u.username AS author_username, u.avatar AS author_avatar, u.role AS author_role, u.points AS author_points,
                    b.name AS board_name, b.slug AS board_slug, b.icon AS board_icon, b.color AS board_color,
                    o.name AS org_name, o.slug AS org_slug, o.avatar AS org_avatar, o.color AS org_color, o.kind AS org_kind
             FROM topics t
             LEFT JOIN users u ON u.id = t.user_id
             LEFT JOIN orgs o ON o.id = t.org_id
             LEFT JOIN boards b ON b.id = t.board_id
             WHERE t.org_id = ? AND $statusSql
             ORDER BY t.id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [(int) $org['id']]
        );

        $items = [];
        foreach ($rows as $t) $items[] = ForumController::mapTopic($t, $me);

        json_out(['items' => $items, 'total' => $total, 'page' => $page, 'pages' => max(1, (int) ceil($total / $size))]);
    }

    /* ---------------- 组织公告 ---------------- */

    /** 组织公告列表 */
    public static function announcements(array $p): void
    {
        Orgs::ensureSchema();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        $me = current_user();
        $role = $me ? Orgs::roleOf((int) $org['id'], (int) $me['id']) : null;
        $visible = $org['status'] === 'active' || ($me && $me['role'] === 'admin') || $role !== null;
        if (!$visible) fail('组织不存在，或尚未通过审核', 404);

        [$page, $size, $offset] = page_params(10, 50);
        $total = (int) DB::val('SELECT COUNT(*) FROM org_announcements WHERE org_id = ?', [(int) $org['id']]);
        $rows = DB::all(
            "SELECT a.*, u.username AS author_username, u.avatar AS author_avatar
             FROM org_announcements a LEFT JOIN users u ON u.id = a.user_id
             WHERE a.org_id = ?
             ORDER BY a.pinned DESC, a.id DESC LIMIT " . (int) $size . ' OFFSET ' . (int) $offset,
            [(int) $org['id']]
        );
        $items = [];
        foreach ($rows as $r) $items[] = self::mapAnnouncement($r);

        json_out([
            'items'     => $items,
            'total'     => $total,
            'page'      => $page,
            'pageSize'  => $size,
            'pages'     => max(1, (int) ceil($total / $size)),
            'canManage' => $org['status'] === 'active' && Orgs::canAnnounce($me, (int) $org['id']),
        ]);
    }

    /** 发布组织公告（负责人 / 管理员 / 编辑） */
    public static function createAnnouncement(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canAnnounce($me, (int) $org['id'])) fail('只有负责人、管理员或编辑可以发布组织公告', 403);
        if ($org['status'] !== 'active') fail('组织通过审核后才能发布公告', 403);

        $title = sensitive_filter(s_inp('title', 120));
        $content = sensitive_filter(s_inp('content', 5000));
        if (mb_strlen($title, 'UTF-8') < 2) fail('公告标题至少 2 个字');
        if (mb_strlen($content, 'UTF-8') < 2) fail('公告内容至少 2 个字');
        $pinned = b_inp('pinned') ? 1 : 0;
        $now = now_str();
        $id = DB::insert('org_announcements', [
            'org_id'     => (int) $org['id'],
            'user_id'    => (int) $me['id'],
            'title'      => $title,
            'content'    => $content,
            'pinned'     => $pinned,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        self::notifyAnnouncement($org, $me, $title);
        audit_log('org.announcement.create', 'org:' . $org['id'], $title);

        $row = DB::one(
            "SELECT a.*, u.username AS author_username, u.avatar AS author_avatar
             FROM org_announcements a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ?",
            [$id]
        );
        json_out(['ok' => true, 'announcement' => self::mapAnnouncement($row ?: [])], 201);
    }

    /** 编辑 / 置顶组织公告 */
    public static function updateAnnouncement(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canAnnounce($me, (int) $org['id'])) fail('无权编辑该组织的公告', 403);
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT * FROM org_announcements WHERE id = ? AND org_id = ?', [$id, (int) $org['id']]);
        if (!$row) fail('公告不存在', 404);

        $data = [];
        if (inp('title') !== null) {
            $title = sensitive_filter(s_inp('title', 120));
            if (mb_strlen($title, 'UTF-8') < 2) fail('公告标题至少 2 个字');
            $data['title'] = $title;
        }
        if (inp('content') !== null) {
            $content = sensitive_filter(s_inp('content', 5000));
            if (mb_strlen($content, 'UTF-8') < 2) fail('公告内容至少 2 个字');
            $data['content'] = $content;
        }
        if (inp('pinned') !== null) $data['pinned'] = b_inp('pinned') ? 1 : 0;
        if (!$data) fail('没有需要更新的内容');
        $data['updated_at'] = now_str();

        DB::update('org_announcements', $data, 'id = ?', [$id]);
        audit_log('org.announcement.update', 'org:' . $org['id'], $id . ' / ' . json_encode(array_keys($data), JSON_UNESCAPED_UNICODE));

        $fresh = DB::one(
            "SELECT a.*, u.username AS author_username, u.avatar AS author_avatar
             FROM org_announcements a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ?",
            [$id]
        );
        json_out(['ok' => true, 'announcement' => self::mapAnnouncement($fresh ?: [])]);
    }

    /** 删除组织公告 */
    public static function deleteAnnouncement(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canAnnounce($me, (int) $org['id'])) fail('无权删除该组织的公告', 403);
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one('SELECT * FROM org_announcements WHERE id = ? AND org_id = ?', [$id, (int) $org['id']]);
        if (!$row) fail('公告不存在', 404);

        DB::exec('DELETE FROM org_announcements WHERE id = ?', [$id]);
        audit_log('org.announcement.delete', 'org:' . $org['id'], $row['title']);
        json_out(['ok' => true]);
    }

    /** 完整成员名单 */
    public static function members(array $p): void
    {
        Orgs::ensureSchema();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        $me = current_user();
        $role = $me ? Orgs::roleOf((int) $org['id'], (int) $me['id']) : null;
        if ($org['status'] !== 'active' && !($me && $me['role'] === 'admin') && $role === null) {
            fail('组织不存在，或尚未通过审核', 404);
        }

        $list = Orgs::members((int) $org['id']);
        // 管理员可见待接受的邀请，方便判断谁还没进来
        $invites = [];
        if (Orgs::canManage($me, (int) $org['id'])) {
            $rows = DB::all(
                "SELECT m.id, m.role, m.title, m.created_at, u.id AS user_id, u.username, u.avatar
                 FROM org_members m JOIN users u ON u.id = m.user_id
                 WHERE m.org_id = ? AND m.status = 'invited' ORDER BY m.id ASC",
                [(int) $org['id']]
            );
            foreach ($rows as $r) {
                $invites[] = [
                    'id'        => (int) $r['id'],
                    'userId'    => (int) $r['user_id'],
                    'username'  => $r['username'],
                    'avatar'    => $r['avatar'],
                    'role'      => $r['role'],
                    'roleLabel' => Orgs::roleLabel((string) $r['role']),
                    'title'     => $r['title'],
                    'invitedAt' => $r['created_at'],
                ];
            }
        }

        json_out([
            'items'   => $list,
            'invites' => $invites,
            'viewer'  => [
                'canManage' => Orgs::canManage($me, (int) $org['id']),
                'isOwner'   => $role === 'owner',
                'role'      => $role,
            ],
        ]);
    }

    /* ---------------- 申请与审核 ---------------- */

    /** 申请创建组织 */
    public static function apply(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        throttle('org_apply', 5, 3600);
        $uid = (int) $me['id'];

        $pending = DB::val("SELECT id FROM orgs WHERE owner_id = ? AND status = 'pending'", [$uid]);
        if ($pending) fail('你已有一个组织正在审核中，请等待管理员处理');

        $name  = s_inp('name', 60);
        $slug  = strtolower(s_inp('slug', 40));
        $kind  = s_inp('kind', 20) ?: 'studio';
        $intro = s_inp('intro', 255);
        $about = s_inp('about', 4000);

        if (mb_strlen($name, 'UTF-8') < 2) fail('组织名称至少 2 个字');
        if (!Orgs::slugOk($slug)) fail('组织标识需 3-40 位小写字母、数字或连字符，且首尾不能是连字符');
        if (!isset(Orgs::KINDS[$kind])) fail('组织类型不合法');
        if (mb_strlen($intro, 'UTF-8') < 10) fail('请填写至少 10 个字的组织简介');
        if (DB::val('SELECT 1 FROM orgs WHERE name = ?', [$name])) fail('该组织名称已被使用');
        if (DB::val('SELECT 1 FROM orgs WHERE slug = ?', [$slug])) fail('该组织标识已被使用');

        $now = now_str();
        $id = DB::insert('orgs', [
            'slug'       => $slug,
            'name'       => $name,
            'kind'       => $kind,
            'intro'      => $intro,
            'about'      => $about !== '' ? $about : null,
            'notice'     => s_inp('notice', 500) ?: null,
            'website'    => self::cleanUrl(s_inp('website', 255)),
            'location'   => s_inp('location', 100) ?: null,
            'contact'    => s_inp('contact', 120) ?: null,
            'tags'       => self::cleanTags(s_inp('tags', 255)),
            'color'      => self::cleanColor(s_inp('color', 20)),
            'founded'    => s_inp('founded', 20) ?: null,
            'status'     => 'pending',
            'owner_id'   => $uid,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        DB::insert('org_members', [
            'org_id'     => $id,
            'user_id'    => $uid,
            'role'       => 'owner',
            'status'     => 'active',
            'joined_at'  => $now,
            'created_at' => $now,
        ]);

        // 通知管理员来审
        $admins = DB::all("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
        foreach ($admins as $a) {
            notify((int) $a['id'], 'system', '有新的组织等待审核', $name . '（' . Orgs::kindLabel($kind) . '）由 ' . $me['username'] . ' 提交', '/admin.html#orgs');
        }
        audit_log('org.apply', 'org:' . $id, $name . ' / ' . $slug);
        json_out(['ok' => true, 'org' => Orgs::map(Orgs::find($id))], 201);
    }

    /** 我加入的组织 + 待处理邀请 + 我的申请状态 */
    public static function mine(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        $uid = (int) $me['id'];

        $rows = DB::all(
            "SELECT o.*, m.role, m.title, m.joined_at,
                    (SELECT COUNT(*) FROM org_members x WHERE x.org_id = o.id AND x.status = 'active') AS member_count,
                    (SELECT COUNT(*) FROM resources r WHERE r.org_id = o.id AND r.status = 'approved') AS resource_count
             FROM org_members m JOIN orgs o ON o.id = m.org_id
             WHERE m.user_id = ? AND m.status = 'active' AND o.status IN ('active','pending','suspended')
             ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'editor' THEN 2 ELSE 3 END, o.name ASC",
            [$uid]
        );
        $orgs = [];
        foreach ($rows as $r) {
            $item = Orgs::map($r);
            $item['role'] = $r['role'];
            $item['roleLabel'] = Orgs::roleLabel((string) $r['role']);
            $item['title'] = $r['title'];
            $item['joinedAt'] = $r['joined_at'];
            $item['stats'] = ['members' => (int) $r['member_count'], 'resources' => (int) $r['resource_count']];
            $orgs[] = $item;
        }

        $inviteRows = DB::all(
            "SELECT m.id AS invite_id, m.role AS member_role, m.created_at AS invited_at,
                    o.*, u.username AS inviter_name
             FROM org_members m
             JOIN orgs o ON o.id = m.org_id
             LEFT JOIN users u ON u.id = m.invited_by
             WHERE m.user_id = ? AND m.status = 'invited'
             ORDER BY m.id DESC",
            [$uid]
        );
        $invites = [];
        foreach ($inviteRows as $r) {
            $invites[] = [
                'id'         => (int) $r['invite_id'],
                'role'       => $r['member_role'],
                'roleLabel'  => Orgs::roleLabel((string) $r['member_role']),
                'invitedAt'  => $r['invited_at'],
                'inviter'    => $r['inviter_name'],
                'org'        => Orgs::map($r),
            ];
        }

        $application = null;
        $app = DB::one(
            'SELECT * FROM orgs WHERE owner_id = ? ORDER BY id DESC LIMIT 1',
            [$uid]
        );
        if ($app) {
            $application = Orgs::map($app);
            $application['stats'] = Orgs::stats((int) $app['id']);
        }

        json_out([
            'orgs'        => $orgs,
            'invites'     => $invites,
            'application' => $application,
            'publishable' => Orgs::publishable($me),
        ]);
    }

    /** 接受邀请 */
    public static function acceptInvite(array $p): void
    {
        $me = require_login();
        $row = self::inviteOrFail($p, (int) $me['id']);
        DB::update('org_members', ['status' => 'active', 'joined_at' => now_str()], 'id = ?', [(int) $row['id']]);

        $org = Orgs::find((int) $row['org_id']);
        if ($org) {
            notify((int) $org['owner_id'], 'system', '组织有新成员加入', $me['username'] . ' 已加入「' . $org['name'] . '」', '/org.html?o=' . $org['slug']);
        }
        audit_log('org.member.join', 'org:' . $row['org_id'], $me['username']);
        json_out(['ok' => true]);
    }

    /** 拒绝邀请 */
    public static function declineInvite(array $p): void
    {
        $me = require_login();
        $row = self::inviteOrFail($p, (int) $me['id']);
        DB::exec('DELETE FROM org_members WHERE id = ?', [(int) $row['id']]);
        audit_log('org.member.decline', 'org:' . $row['org_id'], $me['username']);
        json_out(['ok' => true]);
    }

    /* ---------------- 组织管理 ---------------- */

    /** 编辑组织资料 */
    public static function update(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canManage($me, (int) $org['id'])) fail('只有负责人或管理员可以编辑组织资料', 403);

        $data = [];
        if (inp('name') !== null) {
            $v = s_inp('name', 60);
            if (mb_strlen($v, 'UTF-8') < 2) fail('组织名称至少 2 个字');
            if (DB::val('SELECT 1 FROM orgs WHERE name = ? AND id <> ?', [$v, (int) $org['id']])) fail('该组织名称已被使用');
            $data['name'] = $v;
        }
        if (inp('kind') !== null) {
            $v = s_inp('kind', 20);
            if (!isset(Orgs::KINDS[$v])) fail('组织类型不合法');
            $data['kind'] = $v;
        }
        if (inp('intro') !== null) {
            $v = s_inp('intro', 255);
            if (mb_strlen($v, 'UTF-8') < 10) fail('组织简介至少 10 个字');
            $data['intro'] = $v;
        }
        if (inp('about') !== null) $data['about'] = s_inp('about', 8000);
        if (inp('notice') !== null) $data['notice'] = s_inp('notice', 500);
        if (inp('website') !== null) $data['website'] = self::cleanUrl(s_inp('website', 255));
        if (inp('location') !== null) $data['location'] = s_inp('location', 100);
        if (inp('contact') !== null) $data['contact'] = s_inp('contact', 120);
        if (inp('tags') !== null) $data['tags'] = self::cleanTags(s_inp('tags', 255));
        if (inp('color') !== null) $data['color'] = self::cleanColor(s_inp('color', 20));
        if (inp('founded') !== null) $data['founded'] = s_inp('founded', 20);
        if (inp('cover') !== null) {
            // 自定义头图：空字符串 = 移除；http(s) 外链或本站上传路径二选一
            $newCover = self::cleanCover((string) inp('cover'));
            if ($newCover !== $org['cover']) {
                self::removeLocal($org['cover']);
                $data['cover'] = $newCover;
            }
        }
        if (inp('coverPos') !== null) {
            $data['cover_pos'] = self::cleanCoverPos((string) inp('coverPos'));
        }

        if (!$data) fail('没有需要更新的内容');
        $data['updated_at'] = now_str();
        DB::update('orgs', $data, 'id = ?', [(int) $org['id']]);
        audit_log('org.update', 'org:' . $org['id'], json_encode(array_keys($data), JSON_UNESCAPED_UNICODE));
        json_out(['ok' => true, 'org' => Orgs::map(Orgs::find((int) $org['id']))]);
    }

    /** 组织头像 */
    public static function avatar(array $p): void
    {
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canManage($me, (int) $org['id'])) fail('无权修改该组织的头像', 403);
        $path = self::saveImage('avatar', 'orgs/avatar', (int) $org['id']);
        self::removeLocal($org['avatar']);
        DB::update('orgs', ['avatar' => $path, 'updated_at' => now_str()], 'id = ?', [(int) $org['id']]);
        json_out(['ok' => true, 'avatar' => $path]);
    }

    /** 组织封面 */
    public static function cover(array $p): void
    {
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canManage($me, (int) $org['id'])) fail('无权修改该组织的封面', 403);
        $path = self::saveImage('cover', 'orgs/cover', (int) $org['id']);
        self::removeLocal($org['cover']);
        $pos = $org['cover_pos'] ?? 'center';
        if (inp('pos') !== null) $pos = self::cleanCoverPos((string) inp('pos'));
        DB::update('orgs', ['cover' => $path, 'cover_pos' => $pos, 'updated_at' => now_str()], 'id = ?', [(int) $org['id']]);
        json_out(['ok' => true, 'cover' => $path, 'coverPos' => $pos]);
    }

    /** 邀请成员候选搜索：按用户名部分匹配，并标注「已是成员 / 已邀请」 */
    public static function inviteCandidates(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canManage($me, (int) $org['id'])) fail('只有负责人或管理员可以邀请成员', 403);

        $uid = (int) $me['id'];
        $oid = (int) $org['id'];
        if (!RateLimit::hit("org_invite:{$uid}", 90, 'minute')) fail('搜索太频繁，请稍后再试', 429);

        $q = trim(s_inp('q', 32));
        $q = trim(preg_replace('/^[@＠]+/u', '', $q) ?? $q);
        if (mb_strlen($q, 'UTF-8') > 32) $q = mb_substr($q, 0, 32, 'UTF-8');

        if ($q === '') {
            // 未输入关键词时给最近登录 / 新注册的活跃用户候选
            $rows = DB::all(
                "SELECT u.id, u.username, u.avatar, u.role, m.role AS member_role, m.status AS member_status
                 FROM users u
                 LEFT JOIN org_members m ON m.org_id = ? AND m.user_id = u.id
                 WHERE u.id <> ? AND COALESCE(u.status, 'active') = 'active'
                 ORDER BY CASE WHEN u.last_login_at IS NULL THEN 1 ELSE 0 END, u.last_login_at DESC, u.id DESC
                 LIMIT 8",
                [$oid, $uid]
            );
        } else {
            // 用 ! 做 LIKE 转义符（SQLite / MySQL 都支持 ESCAPE），避免用户名里的 _ % 被当通配符
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q);
            $like = '%' . $escaped . '%';
            $prefix = $escaped . '%';
            $rows = DB::all(
                "SELECT u.id, u.username, u.avatar, u.role, m.role AS member_role, m.status AS member_status
                 FROM users u
                 LEFT JOIN org_members m ON m.org_id = ? AND m.user_id = u.id
                 WHERE u.id <> ? AND COALESCE(u.status, 'active') = 'active'
                   AND LOWER(u.username) LIKE LOWER(?) ESCAPE '!'
                 ORDER BY CASE
                     WHEN LOWER(u.username) = LOWER(?) THEN 0
                     WHEN LOWER(u.username) LIKE LOWER(?) ESCAPE '!' THEN 1
                     ELSE 2
                   END, u.username ASC
                 LIMIT 8",
                [$oid, $uid, $like, $q, $prefix]
            );
        }

        $items = [];
        foreach ($rows as $r) {
            $state = 'available';
            $stateLabel = null;
            $ms = (string) ($r['member_status'] ?? '');
            if ($ms === 'active') {
                $state = 'member';
                $stateLabel = '已是成员';
            } elseif ($ms === 'invited') {
                $state = 'invited';
                $stateLabel = '已邀请';
            }
            $items[] = [
                'id'         => (int) $r['id'],
                'username'   => (string) $r['username'],
                'avatar'     => $r['avatar'] ? (string) $r['avatar'] : null,
                'role'       => (string) ($r['role'] ?: 'user'),
                'state'      => $state,
                'stateLabel' => $stateLabel,
                'memberRole' => $state !== 'available' ? (string) ($r['member_role'] ?? '') : null,
            ];
        }
        json_out(['items' => $items]);
    }

    /** 邀请成员（按用户名） */
    public static function invite(array $p): void
    {
        Orgs::ensureSchema();
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canManage($me, (int) $org['id'])) fail('只有负责人或管理员可以邀请成员', 403);

        $username = trim(s_inp('username', 50));
        if ($username === '') fail('请输入要邀请的用户名');
        $target = DB::one("SELECT id, username, status FROM users WHERE username = ?", [$username]);
        if (!$target) fail('用户不存在：' . $username);
        if ($target['status'] !== 'active') fail('该账号已被封禁，无法邀请');

        $role = s_inp('role', 20) ?: 'member';
        if (!in_array($role, ['admin', 'editor', 'member'], true)) $role = 'member';
        if ($role === 'admin' && !Orgs::isManager(Orgs::roleOf((int) $org['id'], (int) $me['id']))) {
            fail('只有负责人或管理员可以任命管理员', 403);
        }
        $title = s_inp('title', 40) ?: null;

        $existing = Orgs::memberRow((int) $org['id'], (int) $target['id']);
        $now = now_str();
        if ($existing) {
            if ($existing['status'] === 'active') fail('该用户已经是组织成员');
            if ($existing['status'] === 'invited') fail('已向该用户发出邀请，等待对方接受');
            DB::update('org_members', [
                'role' => $role, 'title' => $title, 'status' => 'invited',
                'invited_by' => (int) $me['id'], 'created_at' => $now,
            ], 'id = ?', [(int) $existing['id']]);
        } else {
            DB::insert('org_members', [
                'org_id' => (int) $org['id'], 'user_id' => (int) $target['id'],
                'role' => $role, 'title' => $title, 'status' => 'invited',
                'invited_by' => (int) $me['id'], 'created_at' => $now,
            ]);
        }

        notify(
            (int) $target['id'],
            'system',
            '邀请你加入组织「' . $org['name'] . '」',
            $me['username'] . ' 邀请你以' . Orgs::roleLabel($role) . '身份加入，请在「我的组织」里确认',
            '/user.html#orgs'
        );
        audit_log('org.member.invite', 'org:' . $org['id'], $target['username'] . ' / ' . $role);
        json_out(['ok' => true]);
    }

    /** 调整成员角色 / 头衔 */
    public static function updateMember(array $p): void
    {
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if (!Orgs::canManage($me, (int) $org['id'])) fail('无权管理成员', 403);
        $uid = (int) ($p['uid'] ?? 0);
        $row = Orgs::memberRow((int) $org['id'], $uid);
        if (!$row || $row['status'] !== 'active') fail('成员不存在', 404);
        if ($row['role'] === 'owner') fail('不能修改负责人的身份');

        $myRole = Orgs::roleOf((int) $org['id'], (int) $me['id']);
        $isSiteAdmin = $me['role'] === 'admin';

        $data = [];
        if (inp('role') !== null) {
            $role = s_inp('role', 20);
            if (!in_array($role, ['admin', 'editor', 'member'], true)) fail('角色不合法');
            if ($myRole !== 'owner' && !$isSiteAdmin) fail('只有负责人可以调整成员角色', 403);
            if ($row['role'] === 'admin' && $role !== 'admin' && $myRole !== 'owner' && !$isSiteAdmin) {
                fail('只有负责人可以撤销管理员', 403);
            }
            $data['role'] = $role;
        }
        if (inp('title') !== null) {
            if ($myRole === 'admin' && $row['role'] === 'admin' && (int) $row['user_id'] !== (int) $me['id'] && !$isSiteAdmin) {
                fail('管理员之间不能互相修改头衔', 403);
            }
            $data['title'] = s_inp('title', 40) ?: null;
        }
        if (!$data) fail('没有需要更新的内容');

        DB::update('org_members', $data, 'id = ?', [(int) $row['id']]);
        if (isset($data['role'])) {
            notify($uid, 'system', '你在组织中的身份有变动', '「' . $org['name'] . '」把你设为' . Orgs::roleLabel($data['role']), '/org.html?o=' . $org['slug']);
        }
        audit_log('org.member.update', 'org:' . $org['id'], $uid . ' / ' . json_encode($data, JSON_UNESCAPED_UNICODE));
        json_out(['ok' => true]);
    }

    /** 移除成员 / 成员自己退出 */
    public static function removeMember(array $p): void
    {
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        $uid = (int) ($p['uid'] ?? 0);
        $row = Orgs::memberRow((int) $org['id'], $uid);
        if (!$row) fail('成员不存在', 404);
        if ($row['role'] === 'owner') fail('负责人不能被移除，请先转让或解散组织');

        $self = $uid === (int) $me['id'];
        $myRole = Orgs::roleOf((int) $org['id'], (int) $me['id']);
        if (!$self && !Orgs::canManage($me, (int) $org['id'])) fail('无权移除成员', 403);
        if (!$self && $myRole === 'admin' && $row['role'] === 'admin' && $me['role'] !== 'admin') {
            fail('管理员之间不能互相移除', 403);
        }

        DB::exec('DELETE FROM org_members WHERE id = ?', [(int) $row['id']]);
        if (!$self) {
            notify($uid, 'system', '你已被移出组织', '「' . $org['name'] . '」的管理员将你移出了组织', '/user.html#orgs');
        } else {
            notify((int) $org['owner_id'], 'system', '有成员退出组织', $me['username'] . ' 退出了「' . $org['name'] . '」', '/org.html?o=' . $org['slug']);
        }
        audit_log($self ? 'org.member.leave' : 'org.member.remove', 'org:' . $org['id'], (string) $uid);
        json_out(['ok' => true]);
    }

    /** 解散组织（负责人） */
    public static function dissolve(array $p): void
    {
        $me = require_login();
        $org = self::orgOrFail((string) ($p['slug'] ?? ''));
        if ((int) $org['owner_id'] !== (int) $me['id'] && $me['role'] !== 'admin') fail('只有负责人可以解散组织', 403);

        DB::update('orgs', ['status' => 'dissolved', 'updated_at' => now_str()], 'id = ?', [(int) $org['id']]);
        DB::exec('DELETE FROM org_members WHERE org_id = ?', [(int) $org['id']]);
        try {
            Orgs::ensureSchema();
            DB::exec('DELETE FROM org_follows WHERE org_id = ?', [(int) $org['id']]);
            DB::exec('DELETE FROM org_announcements WHERE org_id = ?', [(int) $org['id']]);
        } catch (Throwable $e) {}
        audit_log('org.dissolve', 'org:' . $org['id'], $org['name']);
        json_out(['ok' => true]);
    }

    /* ---------------- 内部工具 ---------------- */

    /** 公告输出结构 */
    private static function mapAnnouncement(array $r): array
    {
        return [
            'id'        => (int) ($r['id'] ?? 0),
            'title'     => (string) ($r['title'] ?? ''),
            'content'   => (string) ($r['content'] ?? ''),
            'pinned'    => !empty($r['pinned']),
            'createdAt' => $r['created_at'] ?? '',
            'updatedAt' => $r['updated_at'] ?? ($r['created_at'] ?? ''),
            'author'    => [
                'id'       => (int) ($r['user_id'] ?? 0),
                'username' => $r['author_username'] ?? '已注销',
                'avatar'   => $r['author_avatar'] ?? null,
            ],
        ];
    }

    /** 公告通知：组织有效成员 + 关注者（排除发布者，单次最多 500 人） */
    private static function notifyAnnouncement(array $org, array $actor, string $title): void
    {
        $orgId = (int) $org['id'];
        $actorId = (int) $actor['id'];
        $ids = [];
        try {
            foreach (DB::all("SELECT user_id FROM org_members WHERE org_id = ? AND status = 'active'", [$orgId]) as $r) {
                $ids[(int) $r['user_id']] = true;
            }
        } catch (Throwable $e) {}
        try {
            foreach (DB::all('SELECT user_id FROM org_follows WHERE org_id = ?', [$orgId]) as $r) {
                $ids[(int) $r['user_id']] = true;
            }
        } catch (Throwable $e) {}
        unset($ids[$actorId]);

        $link = '/org.html?o=' . $org['slug'] . '#announcements';
        $sent = 0;
        foreach (array_keys($ids) as $uid) {
            if ($sent >= 500) break;
            notify((int) $uid, 'system', '「' . $org['name'] . '」发布了新公告', $title, $link);
            $sent++;
        }
    }

    public static function orgOrFail(string $slug): array
    {
        $org = Orgs::findBySlug($slug);
        if (!$org) fail('组织不存在', 404);
        if ($org['status'] === 'dissolved') fail('该组织已解散', 404);
        return $org;
    }

    private static function inviteOrFail(array $p, int $uid): array
    {
        $id = (int) ($p['id'] ?? 0);
        $row = DB::one("SELECT * FROM org_members WHERE id = ? AND user_id = ? AND status = 'invited'", [$id, $uid]);
        if (!$row) fail('邀请不存在或已处理', 404);
        return $row;
    }

    /** 组织头像 / 封面上传 */
    private static function saveImage(string $field, string $sub, int $orgId): string
    {
        if (empty($_FILES[$field]) || ($_FILES[$field]['error'] ?? 0) !== UPLOAD_ERR_OK) {
            fail($field === 'cover' ? '请选择封面图片' : '请选择头像图片');
        }
        $f = $_FILES[$field];
        $max = $field === 'cover' ? 6 * 1024 * 1024 : 3 * 1024 * 1024;
        if ($f['size'] > $max) fail('图片不能超过 ' . ($max / 1024 / 1024) . 'MB');
        $ext = safe_ext($f['name']);
        if (!in_array($ext, ResourceController::IMAGE_EXT, true)) fail('仅支持 PNG / JPG / WEBP / GIF / AVIF');

        $dir = upload_dir($sub);
        $name = random_name() . '.' . $ext;
        if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) fail('图片保存失败，请检查 uploads 目录权限', 500);
        return $sub . '/' . $name;
    }

    /** 换图/解散时清掉本站旧文件（外链图不管） */
    private static function removeLocal(?string $path): void
    {
        if (!$path || !str_starts_with($path, 'orgs/')) return;
        $abs = ROOT . '/uploads/' . $path;
        if (is_file($abs)) @unlink($abs);
    }

    private static function cleanColor(string $color): string
    {
        return preg_match('/^#[0-9a-fA-F]{6}$/', $color) ? $color : '#7c5cff';
    }

    /** 头图取值：空 = 移除；允许 http(s) 图片外链或本站上传路径 */
    private static function cleanCover(string $v): ?string
    {
        $v = trim($v);
        if ($v === '') return null;
        if (preg_match('~^https?://~i', $v)) {
            if (!filter_var($v, FILTER_VALIDATE_URL)) fail('头图链接格式不正确');
            if (mb_strlen($v, 'UTF-8') > 255) fail('头图链接过长，请换一个较短的地址');
            return $v;
        }
        if (preg_match('~^orgs/cover/[A-Za-z0-9._-]+$~', $v)) return $v;
        fail('头图需为本地上传图片或 http(s) 图片链接');
    }

    /** 头图裁切位置：top / center / bottom */
    private static function cleanCoverPos(string $v): string
    {
        $v = trim($v);
        return in_array($v, ['top', 'center', 'bottom'], true) ? $v : 'center';
    }

    private static function cleanTags(string $tags): ?string
    {
        $list = Orgs::tagsToArray($tags);
        return $list ? implode(',', $list) : null;
    }

    private static function cleanUrl(string $url): ?string
    {
        $url = trim($url);
        if ($url === '') return null;
        if (!preg_match('~^https?://~i', $url)) $url = 'https://' . $url;
        return mb_substr($url, 0, 255);
    }
}
