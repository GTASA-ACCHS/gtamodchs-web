<?php
/**
 * 资源：列表 / 详情 / 上传 / 下载 / 评论 / 点赞 / 收藏
 */
class ResourceController
{
    private const EXT_WHITELIST = ['zip', 'rar', '7z', 'exe'];

    public const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'];

    /**
     * 校验图片字段：允许外链 http(s)、images/ 前缀对象键，或空。
     * 拒绝路径穿越，杜绝拿它读付费文件。
     * 按值清洗（create/update 共用）。
     */
    public static function normalizeImage(?string $raw, string $field): string
    {
        $v = trim((string) $raw);
        if ($v === '') return '';
        if (mb_strlen($v, 'UTF-8') > 300) fail($field . ' 地址过长');
        if (str_contains($v, '..') || str_contains($v, "\0")) fail($field . ' 地址无效');
        if (preg_match('#^https?://#i', $v)) return $v;      // 外链
        if (str_starts_with($v, 'images/')) return $v;       // 对象存储图片
        if (!Storage::isRemote() && preg_match('#^[\w\-/]+\.[a-z0-9]+$#i', $v)) {
            return $v;                                        // 本地 uploads/ 相对路径
        }
        fail($field . ' 格式不正确（需为 images/ 开头的对象键或 http(s) 外链）');
        return '';
    }

    /**
     * 校验单个演示/教程视频地址：允许空、http(s) 外链，或 videos/ 前缀对象键（MP4/WebM）。
     * 对象键只能指向公开播放的 videos/，避免把付费资源 files/ 暴露成可播放地址。
     * $label 用于批量校验时附加「演示视频第 N 行」定位。
     */
    public static function normalizeVideo(?string $raw, string $field = '演示视频', string $label = ''): string
    {
        $label = $label !== '' ? $label : $field;
        $v = trim((string) $raw);
        if ($v === '') return '';
        if (mb_strlen($v, 'UTF-8') > 500) fail($label . ' 地址过长');
        if (str_contains($v, '..') || str_contains($v, "\0")) fail($label . ' 地址无效');
        if (preg_match('#^https?://#i', $v)) return $v;
        if (Storage::isVideoKey($v)) {
            $ext = strtolower(pathinfo($v, PATHINFO_EXTENSION));
            if (in_array($ext, ['mp4', 'webm'], true)) return $v;
        }
        fail($label . ' 需为 http(s) 视频链接，或 videos/ 开头的 MP4 / WebM 对象键');
        return '';
    }

    /**
     * 校验「演示 / 教程视频」多行列表并规范化为存储文本。
     * 每行一条，格式：`标题$视频地址`（也可只写视频地址）；兼容旧版单条地址。
     * 最多 20 个视频，整体长度限制 12000 字符；返回以 \n 连接的规范文本（空则返回 ''）。
     */
    public static function normalizeVideoList(?string $raw, string $field = '演示视频'): string
    {
        $raw = str_replace(["\r\n", "\r"], "\n", trim((string) $raw));
        if ($raw === '') return '';
        if (mb_strlen($raw, 'UTF-8') > 12000) fail($field . '列表内容过长（最多 12000 字）');
        $lines = explode("\n", $raw);
        $out = [];
        $count = 0;
        foreach ($lines as $i => $line) {
            $line = trim($line);
            if ($line === '') continue;
            $count++;
            if ($count > 20) fail($field . '最多添加 20 个视频');
            $label = $field . '第 ' . $count . ' 条';
            // 支持半角 / 全角美元符号分隔，取最靠前的分隔符；标题里不允许再出现分隔符
            $p1 = strpos($line, '$');
            $p2 = strpos($line, '＄');
            $pos = false;
            if ($p1 !== false && $p2 !== false) $pos = min($p1, $p2);
            elseif ($p1 !== false) $pos = $p1;
            elseif ($p2 !== false) $pos = $p2;
            $title = '';
            $url = $line;
            if ($pos !== false) {
                // $pos 是字节偏移；按分隔符本身长度切分，避免把全角 ＄ 切坏或中文标题偏移错位
                $sep = $line[$pos] === '$' ? '$' : '＄';
                $title = trim(substr($line, 0, $pos));
                $url = trim(substr($line, $pos + strlen($sep)));
            }
            $url = self::normalizeVideo($url, $field, $label);
            if ($url === '') fail($label . '缺少视频地址');
            $title = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $title);
            $title = trim(str_replace(['$', '＄'], ' ', (string) $title));
            if (mb_strlen($title, 'UTF-8') > 60) $title = mb_substr($title, 0, 60, 'UTF-8');
            if ($title !== '') $title = sensitive_filter($title);
            $out[] = $title !== '' ? $title . '$' . $url : $url;
        }
        return implode("\n", $out);
    }

    /**
     * 把存储的多行视频文本解析为前端使用的数组。
     * 返回 [['title' => string, 'url' => string, 'playUrl' => string], ...]（跳过无效/未公开项）。
     */
    public static function parseVideoList(string $raw): array
    {
        $raw = str_replace(["\r\n", "\r"], "\n", trim($raw));
        if ($raw === '') return [];
        $out = [];
        foreach (explode("\n", $raw) as $line) {
            $line = trim($line);
            if ($line === '') continue;
            $p1 = strpos($line, '$');
            $p2 = strpos($line, '＄');
            $pos = false;
            if ($p1 !== false && $p2 !== false) $pos = min($p1, $p2);
            elseif ($p1 !== false) $pos = $p1;
            elseif ($p2 !== false) $pos = $p2;
            $title = '';
            $url = $line;
            if ($pos !== false) {
                $sep = $line[$pos] === '$' ? '$' : '＄';
                $title = trim(substr($line, 0, $pos));
                $url = trim(substr($line, $pos + strlen($sep)));
            }
            if ($url === '' || str_contains($url, '..') || str_contains($url, "\0")) continue;
            $play = '';
            if (preg_match('#^https?://#i', $url)) {
                $play = $url;
            } elseif (Storage::isVideoKey($url)) {
                $ext = strtolower(pathinfo($url, PATHINFO_EXTENSION));
                if (in_array($ext, ['mp4', 'webm'], true)) $play = self::videoPlayUrl($url);
            }
            if ($play === '') continue;
            $out[] = ['title' => $title, 'url' => $url, 'playUrl' => $play];
        }
        return $out;
    }

    /** 演示视频解析为可播放地址：外链原样返回，videos/ 对象键走 /api/video 302 签名播放 */
    public static function videoPlayUrl(string $raw): string
    {
        $v = trim($raw);
        if ($v === '') return '';
        if (preg_match('#^https?://#i', $v)) return $v;
        if (Storage::isVideoKey($v)) return apiUrl('/api/video?key=' . $v);
        return '';
    }

    /**
     * 资源查询公共 SELECT。
     * 列表/相关推荐传 false：只取摘要片段，不把 content / demo_video 两个 MEDIUMTEXT
     * 从 MySQL 拖到 PHP（旧代码 SELECT r.* 后再 unset，传输和内存已经浪费了）。
     */
    private static function baseSelect(bool $withHeavy = true): string
    {
        // 组织署名的内容：org 仅在组织正常（active）时带出，组织被停用/解散后自动回落到个人署名
        // 组织表未就绪时 Orgs::join() 返回空、orgCols() 返回同名 NULL，查询退化成纯个人署名
        $orgCols = Orgs::orgCols();
        $orgJoin = Orgs::join('r');
        $cols = $withHeavy
            ? 'r.*'
            : 'r.id, r.title, r.summary, SUBSTR(r.content, 1, 600) AS content_excerpt, '
                . 'r.version, r.license, r.points, r.tags, r.status, r.reject_reason, '
                . 'r.is_featured, r.pinned, r.comments_locked, r.file_name, r.file_size, r.file_type, '
                . 'r.file_path, r.external_url, r.download_count, r.view_count, r.like_count, '
                . 'r.comment_count, r.rating_count, r.rating_sum, r.created_at, r.updated_at, '
                . 'r.user_id, r.category_id, r.cover_image, r.banner_image';
        return "SELECT {$cols}, c.name AS cat_name, c.slug AS cat_slug, c.icon AS cat_icon, c.color AS cat_color,
                       u.username AS author_username, u.avatar AS author_avatar, u.role AS author_role,
                       u.points AS author_points, u.signature AS author_signature,
                       {$orgCols}
                FROM resources r
                JOIN resource_categories c ON c.id = r.category_id
                LEFT JOIN users u ON u.id = r.user_id
                {$orgJoin}";
    }

    public static function map($r, ?array $viewer = null, bool $detail = false): array
    {
        if (!$r) return [];
        $rating = ((int) $r['rating_count'] > 0) ? round((int) $r['rating_sum'] / (int) $r['rating_count'], 1) : 0;
        $tags = [];
        if (!empty($r['tags'])) {
            foreach (explode(',', $r['tags']) as $t) {
                $t = trim($t);
                if ($t !== '') $tags[] = $t;
            }
        }
        $demoVideoRaw = (string) ($r['demo_video'] ?? '');
        $demoVideos = self::parseVideoList($demoVideoRaw);
        // 列表查询只带 content_excerpt（前 600 字）；详情页仍是完整 content
        $content = (string) ($r['content_excerpt'] ?? $r['content'] ?? '');
        $out = [
            'id'            => (int) $r['id'],
            'title'         => $r['title'],
            'summary'       => $r['summary'],
            'content'       => $content,
            'excerpt'       => plain_text($content ?: $r['summary'], 150),
            'coverImage'    => UploadController::imageUrl((string) ($r['cover_image'] ?? '')),
            'bannerImage'   => UploadController::imageUrl((string) ($r['banner_image'] ?? '')),
            'coverImageKey'  => (string) ($r['cover_image'] ?? ''),
            'bannerImageKey' => (string) ($r['banner_image'] ?? ''),
            'demoVideo'      => $demoVideoRaw,
            'demoVideos'     => $demoVideos,
            'demoVideoUrl'   => (string) ($demoVideos[0]['playUrl'] ?? ''),
            'version'       => $r['version'],
            'license'       => $r['license'],
            'points'        => (int) $r['points'],
            'tags'          => $tags,
            'status'        => $r['status'],
            'rejectReason'  => $r['reject_reason'],
            'featured'      => (bool) $r['is_featured'],
            'pinned'        => !empty($r['pinned']),
            'commentsLocked'=> !empty($r['comments_locked']),
            'fileName'      => $r['file_name'],
            'fileSize'      => (int) $r['file_size'],
            'fileType'      => $r['file_type'],
            'hasFile'       => !empty($r['file_path']),
            'externalUrl'   => $r['external_url'],
            'sha256'        => (string) ($r['file_sha256'] ?? ''),
            'changelog'     => (string) ($r['changelog'] ?? ''),
            'mirrorUrls'    => parse_mirror_urls($r['mirror_urls'] ?? ''),
            'downloadCount' => (int) $r['download_count'],
            'viewCount'     => (int) $r['view_count'],
            'likeCount'     => (int) $r['like_count'],
            'commentCount'  => (int) $r['comment_count'],
            'rating'        => $rating,
            'ratingCount'   => (int) $r['rating_count'],
            'createdAt'     => $r['created_at'],
            'updatedAt'     => $r['updated_at'],
            'author'        => [
                'id'        => (int) ($r['user_id'] ?? 0),
                'username'  => $r['author_username'] ?? '已注销',
                'avatar'    => $r['author_avatar'] ?? null,
                'role'      => $r['author_role'] ?? 'user',
                'points'    => (int) ($r['author_points'] ?? 0),
                'signature' => $r['author_signature'] ?? null,
            ],
            // 以组织名义发布时：署名主体是组织，个人身份作为「由 @某人 发布」保留
            'org'           => empty($r['org_name']) ? null : [
                'name'      => $r['org_name'],
                'slug'      => $r['org_slug'],
                'avatar'    => $r['org_avatar'] ?? null,
                'color'     => $r['org_color'] ?? '#7c5cff',
                'kind'      => $r['org_kind'] ?? 'studio',
                'kindLabel' => Orgs::kindLabel((string) ($r['org_kind'] ?? 'studio')),
            ],
            'category'      => [
                'id'    => (int) $r['category_id'],
                'name'  => $r['cat_name'] ?? '',
                'slug'  => $r['cat_slug'] ?? '',
                'icon'  => $r['cat_icon'] ?? 'layers',
                'color' => $r['cat_color'] ?? '#7c5cff',
            ],
            'mine'          => $viewer ? ((int) $viewer['id'] === (int) $r['user_id']) : false,
        ];
        if ($viewer) {
            $out['liked'] = (bool) ($r['liked'] ?? false);
            $out['favorited'] = (bool) ($r['favorited'] ?? false);
            $out['downloaded'] = (bool) ($r['downloaded'] ?? false);
        }
        if ($detail) {
            // 仅详情页返回：订阅人数、更新历史、当前订阅渠道与邮件可用性（列表不查，避免 N+1）
            $out['updates'] = ResourceSubscriptions::updatesForResource((int) $r['id']);
            $out['subscriberCount'] = ResourceSubscriptions::countForResource((int) $r['id']);
            if ($viewer) {
                $sub = ResourceSubscriptions::find((int) $viewer['id'], (int) $r['id']);
                $out['subscription'] = $sub ? [
                    'site'  => (int) $sub['notify_site'] === 1,
                    'email' => (int) $sub['notify_email'] === 1,
                ] : null;
                $out['canEmail'] = ResourceSubscriptions::canEmail($viewer);
            }
        }
        return $out;
    }

    /** 资源列表 */
    public static function index(array $p): void
    {
        require_installed();
        [$page, $size, $offset] = page_params(12, 60);

        $q = s_inp('q', 60);
        $category = s_inp('category', 40);
        $tag = s_inp('tag', 30);
        $sort = s_inp('sort', 20) ?: 'latest';
        $featured = b_inp('featured');

        $where = ["r.status = 'approved'"];
        $params = [];
        if ($q !== '') {
            $matchSql = Search::match('resources', $q);
            if ($matchSql !== null) {
                $where[] = $matchSql;
            } else {
                $where[] = '(r.title LIKE ? OR r.summary LIKE ? OR r.tags LIKE ?)';
                $like = '%' . $q . '%';
                array_push($params, $like, $like, $like);
            }
        }
        if ($category !== '') {
            if (ctype_digit($category)) {
                $where[] = 'c.id = ?';
                $params[] = (int) $category;
            } else {
                $where[] = 'c.slug = ?';
                $params[] = $category;
            }
        }
        if ($tag !== '') {
            $where[] = 'r.tags LIKE ?';
            $params[] = '%' . $tag . '%';
        }
        if ($featured) $where[] = 'r.is_featured = 1';

        // 置顶资源在任意排序下都排在最前（否则切换排序后置顶就「失效」）
        $orders = [
            'latest'    => 'r.pinned DESC, r.created_at DESC',
            'hot'       => 'r.pinned DESC, (r.download_count * 2 + r.view_count * 0.2 + r.like_count * 8) DESC',
            'downloads' => 'r.pinned DESC, r.download_count DESC',
            'rating'    => 'r.pinned DESC, CASE WHEN r.rating_count > 0 THEN r.rating_sum * 1.0 / r.rating_count ELSE 0 END DESC, r.rating_count DESC',
            'views'     => 'r.pinned DESC, r.view_count DESC',
        ];
        $orderBy = $orders[$sort] ?? $orders['latest'];
        $whereSql = implode(' AND ', $where);

        $total = (int) DB::val(
            "SELECT COUNT(*) FROM resources r JOIN resource_categories c ON c.id = r.category_id WHERE $whereSql",
            $params
        );

        $rows = DB::all(
            self::baseSelect(false) . " WHERE $whereSql ORDER BY $orderBy LIMIT " . (int) $size . " OFFSET " . (int) $offset,
            $params
        );

        $items = [];
        foreach ($rows as $r) {
            $m = self::map($r);
            unset($m['content']);
            $items[] = $m;
        }

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
        ]);
    }

    /** 分类 */
    public static function categories(array $p): void
    {
        require_installed();
        $rows = DB::all(
            "SELECT c.*, (SELECT COUNT(*) FROM resources r WHERE r.category_id = c.id AND r.status = 'approved') AS cnt
             FROM resource_categories c ORDER BY c.sort ASC, c.id ASC"
        );
        $items = [];
        foreach ($rows as $c) {
            $items[] = [
                'id' => (int) $c['id'], 'name' => $c['name'], 'slug' => $c['slug'],
                'icon' => $c['icon'], 'description' => $c['description'], 'color' => $c['color'],
                'background' => (string) ($c['background'] ?? ''),
                'count' => (int) $c['cnt'],
            ];
        }
        json_out(['items' => $items]);
    }

    /** 热门标签 */
    public static function tags(array $p): void
    {
        require_installed();
        $rows = DB::all("SELECT tags FROM resources WHERE status = 'approved' AND tags IS NOT NULL AND tags <> ''");
        $map = [];
        foreach ($rows as $r) {
            foreach (explode(',', $r['tags']) as $t) {
                $t = trim($t);
                if ($t === '') continue;
                $map[$t] = ($map[$t] ?? 0) + 1;
            }
        }
        arsort($map);
        $items = [];
        foreach (array_slice($map, 0, 28, true) as $name => $count) {
            $items[] = ['name' => $name, 'count' => $count];
        }
        json_out(['items' => $items]);
    }

    /** 详情 */
    public static function show(array $p): void
    {
        require_installed();
        $id = (int) ($p['id'] ?? 0);
        $viewer = current_user();
        $uid = (int) ($viewer['id'] ?? 0);

        $r = DB::one(self::baseSelect() . ' WHERE r.id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);
        if ($r['status'] !== 'approved' && !is_staff($viewer) && $uid !== (int) $r['user_id']) {
            fail('资源不存在或未公开', 404);
        }

        if ($uid) {
            $r['liked'] = (bool) DB::val("SELECT 1 FROM likes WHERE user_id = ? AND target_type = 'resource' AND target_id = ?", [$uid, $id]);
            $r['favorited'] = (bool) DB::val('SELECT 1 FROM favorites WHERE user_id = ? AND resource_id = ?', [$uid, $id]);
            $r['downloaded'] = (bool) DB::val('SELECT 1 FROM downloads WHERE user_id = ? AND resource_id = ?', [$uid, $id]);
        }

        // 同一访客当天只计一次，作者本人浏览不计
        if (ViewStats::hit('resource', $id, (int) $r['user_id'])) {
            DB::exec('UPDATE resources SET view_count = view_count + 1 WHERE id = ?', [$id]);
            $r['view_count'] = (int) $r['view_count'] + 1;
        }

        $comments = DB::all(
            "SELECT cm.*, u.username, u.avatar, u.role, u.points
             FROM resource_comments cm LEFT JOIN users u ON u.id = cm.user_id
             WHERE cm.resource_id = ? AND cm.status = 'visible'
             ORDER BY cm.created_at DESC, cm.id DESC",
            [$id]
        );
        $cItems = [];
        foreach ($comments as $c) {
            $cItems[] = [
                'id'        => (int) $c['id'],
                'content'   => $c['content'],
                'images'    => comment_images_view($c['images'] ?? ''),
                'rating'    => $c['rating'] !== null ? (int) $c['rating'] : null,
                'createdAt' => $c['created_at'],
                'user'      => [
                    'id' => (int) $c['user_id'], 'username' => $c['username'] ?? '已注销',
                    'avatar' => $c['avatar'] ?? null, 'role' => $c['role'] ?? 'user',
                    'points' => (int) ($c['points'] ?? 0),
                ],
                'mine'      => $uid === (int) $c['user_id'],
            ];
        }

        $related = DB::all(
            self::baseSelect(false) . " WHERE r.status = 'approved' AND r.category_id = ? AND r.id <> ? ORDER BY r.download_count DESC LIMIT 4",
            [$r['category_id'], $id]
        );
        $relItems = [];
        foreach ($related as $x) {
            $m = self::map($x);
            unset($m['content']);
            $relItems[] = $m;
        }

        json_out(['resource' => self::map($r, $viewer, true), 'comments' => $cItems, 'related' => $relItems]);
    }

    /* ---------- 下载人机验证（滑块拼图，无第三方依赖 / 无 GD） ---------- */

    /** 生成滑块挑战：缺口位置前端出图，后端只发令牌，不泄露答案 */
    public static function verifyChallenge(array $p): void
    {
        require_installed();
        $u = require_login();
        throttle('verify_' . (int) $u['id'], 20, 60);
        $token = bin2hex(random_bytes(16));
        $_SESSION['slide_challenge'] = [
            'token' => $token,
            'at'    => microtime(true),
            'exp'   => time() + 120,
        ];
        json_out(['token' => $token, 'serverTime' => (int) round(microtime(true) * 1000)]);
    }

    /** 校验拖动轨迹，通过则签发 5 分钟下载凭证 */
    public static function verifyCheck(array $p): void
    {
        require_installed();
        $u = require_login();
        $token = s_inp('token', 80);
        $duration = max(0, i_inp('duration', 0));
        $rawPoints = inp('points', []);
        $points = is_array($rawPoints) ? array_slice($rawPoints, 0, 150) : [];

        $c = $_SESSION['slide_challenge'] ?? null;
        unset($_SESSION['slide_challenge']); // 挑战一次性消费，防重放
        if (!$c || !hash_equals((string) ($c['token'] ?? ''), $token)) fail('验证已失效，请重试', 400);
        if (time() > (int) ($c['exp'] ?? 0)) fail('验证超时，请重试', 400);

        // 行为校验：真人拖动有采样点、有加减速；脚本瞬移没有
        if (count($points) < 6) fail('轨迹异常，请按住滑块缓慢拖动到缺口', 403);
        if ($duration < 300) fail('操作过快，请按住滑块拖动', 403);
        if ($duration > 30000) fail('操作超时，请重试', 403);

        $deltas = [];
        for ($i = 1; $i < count($points); $i++) {
            $d = abs((float) $points[$i] - (float) $points[$i - 1]);
            if ($d > 0.3) $deltas[] = $d;
        }
        if (count($deltas) < 4) fail('轨迹异常，请按住滑块拖动', 403);
        $avg = array_sum($deltas) / count($deltas);
        $variance = 0.0;
        foreach ($deltas as $d) $variance += ($d - $avg) * ($d - $avg);
        $variance /= count($deltas);
        // 完全匀速（方差极小）判为机器
        if ($avg > 0 && $variance < 0.3) fail('轨迹异常，请重试', 403);

        $_SESSION['dl_verify'] = ['at' => time(), 'exp' => time() + 300];
        json_out(['ok' => true, 'expiresIn' => 300]);
    }

    private static function downloadVerified(): bool
    {
        $v = $_SESSION['dl_verify'] ?? null;
        return $v && time() <= (int) ($v['exp'] ?? 0);
    }

    /** 下载（鉴权 + 扣积分 + 分成） */
    /** file_path 是否是对象存储键（区别于 uploads/ 下的本地相对路径） */
    private static function isRemoteKey(string $path): bool
    {
        if ($path === '' || !Storage::isRemote()) return false;
        $prefix = Storage::config()['prefix'];
        return $prefix !== '' && str_starts_with($path, $prefix . '/');
    }

    public static function file(array $p): void
    {
        require_installed();
        $viewer = require_login();
        // 人机验证：未通过则拒绝下载（前端应先弹出滑块验证）
        if (!self::downloadVerified()) fail('请先完成人机验证后再下载', 403);
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r || $r['status'] !== 'approved') fail('资源不存在', 404);

        if (!empty($r['external_url']) && empty($r['file_path'])) {
            json_out(['externalUrl' => $r['external_url']]);
        }
        if (empty($r['file_path'])) fail('该资源暂未提供下载文件', 404);

        // 远程对象存储：不做本地文件校验，稍后 302 到存储/CDN
        $isRemote = Storage::isRemote() && self::isRemoteKey($r['file_path']);

        $abs = null;
        if (!$isRemote) {
            $abs = realpath(ROOT . '/uploads/' . $r['file_path']);
            $base = realpath(ROOT . '/uploads');
            if (!$abs || !$base || strpos($abs, $base) !== 0 || !is_file($abs)) {
                fail('文件已丢失，请联系管理员', 404);
            }
        }

        $uid = (int) $viewer['id'];
        // 防刷签名：同一登录账号每小时最多发起 30 次资源下载（按数据库窗口计数，换浏览器也算）
        if (!RateLimit::hit('dl:res:u:' . $uid, 30, 'hour')) {
            fail('下载过于频繁，请稍后再试', 429);
        }
        $owner = ((int) $r['user_id'] === $uid);
        $staff = is_staff($viewer);
        $already = (bool) DB::val('SELECT 1 FROM downloads WHERE user_id = ? AND resource_id = ?', [$uid, $id]);
        $pointsOff = !Settings::bool('points.enabled', true);
        $price = ($owner || $staff || $already || $pointsOff) ? 0 : (int) $r['points'];

        if ($price > 0) {
            $balance = (int) DB::val('SELECT points FROM users WHERE id = ?', [$uid]);
            if ($balance < $price) fail("积分不足，需要 {$price} 积分（当前 {$balance}）", 402);
        }

        DB::begin();
        try {
            if ($price > 0) {
                add_points($uid, -$price, '下载资源：' . mb_substr($r['title'], 0, 30, 'UTF-8'));
                add_points((int) $r['user_id'], max(1, (int) round($price * 0.8)), '资源被下载：' . mb_substr($r['title'], 0, 30, 'UTF-8'));
            }
            if (!$already) {
                DB::insert('downloads', [
                    'resource_id' => $id,
                    'user_id'     => $uid,
                    'points'      => $price,
                    'ip'          => client_ip(),
                    'created_at'  => now_str(),
                ]);
            }
            DB::exec('UPDATE resources SET download_count = download_count + 1 WHERE id = ?', [$id]);
            DB::commit();
        } catch (Throwable $ex) {
            DB::rollback();
            throw $ex;
        }

        // 文件下载统计：同一登录用户每天对同一文件只计一次
        DownloadStats::track('resource', $id);

        // 下载时保留原始文件名；旧资源没记录 file_name 时退回「标题 + 扩展名」
        $downloadName = Storage::sanitizeFilename((string) ($r['file_name'] ?? ''), 160);
        if ($downloadName === '') {
            $ext = (string) ($r['file_type'] ?: safe_ext((string) $r['file_path']));
            $downloadName = Storage::sanitizeFilename(trim(str_replace(['/', '\\'], '_', (string) $r['title'])) . ($ext !== '' ? '.' . $ext : ''), 160);
        }

        if ($isRemote) {
            // 带上资源原始文件名，避免下载到 COS 的随机对象名
            $url = Storage::downloadUrl($r['file_path'], 600, $downloadName);
            header('Cache-Control: no-store');
            header('Location: ' . $url, true, 302);
            exit;
        }

        self::stream_file($abs, $downloadName !== '' ? $downloadName : basename($abs), $r['file_type']);
    }

    private static function stream_file(string $abs, string $name, ?string $type): void
    {
        if (function_exists('set_time_limit')) @set_time_limit(0);
        while (ob_get_level() > 0) @ob_end_clean();

        $mime = 'application/octet-stream';
        if ($type) {
            $map = [
                'pdf' => 'application/pdf', 'zip' => 'application/zip', 'rar' => 'application/vnd.rar',
                '7z' => 'application/x-7z-compressed', 'exe' => 'application/vnd.microsoft.portable-executable',
                'txt' => 'text/plain; charset=utf-8', 'md' => 'text/markdown; charset=utf-8',
                'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg',
                'gif' => 'image/gif', 'webp' => 'image/webp', 'svg' => 'image/svg+xml',
                'mp4' => 'video/mp4', 'mp3' => 'audio/mpeg',
            ];
            $mime = $map[strtolower($type)] ?? $mime;
        }

        header('Content-Type: ' . $mime);
        header('Content-Length: ' . filesize($abs));
        header('Content-Disposition: ' . Storage::attachmentDisposition($name));
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, max-age=0, must-revalidate');
        readfile($abs);
        exit;
    }

    /** 发布资源（文件或外链） */
    public static function create(array $p): void
    {
        require_installed();
        $u = require_login();

        $title = s_inp('title', 100);
        $summary = s_inp('summary', 300);
        $content = s_inp('content', 30000);
        $categoryId = i_inp('categoryId', i_inp('category', 0));
        $points = max(0, min(999, i_inp('points', 0)));
        $tags = s_inp('tags', 200);
        $version = s_inp('version', 40);
        $license = s_inp('license', 60);
        $externalUrl = s_inp('externalUrl', 500);
        $coverImage = self::normalizeImage(inp('coverImage'), '封面图');
        $bannerImage = self::normalizeImage(inp('bannerImage'), '横幅图');
        $demoVideo = self::normalizeVideoList((string) (inp('demoVideo') ?? ''), '演示视频');
        $changelog = s_inp('changelog', 10000);
        try {
            $mirrorUrls = normalize_mirror_urls((string) ($_REQUEST['mirrorUrls'] ?? ''));
        } catch (Throwable $e) {
            fail($e->getMessage());
        }
        $fileSha256 = strtolower(trim((string) s_inp('fileSha256', 64)));
        if ($fileSha256 !== '' && !preg_match('/^[a-f0-9]{64}$/', $fileSha256)) {
            $fileSha256 = '';
        }

        if (mb_strlen($title, 'UTF-8') < 4) fail('标题至少 4 个字');
        if (mb_strlen($summary, 'UTF-8') < 10) fail('简介至少 10 个字');
        if (mb_strlen($content, 'UTF-8') < 20) fail('详细说明至少 20 个字');
        if (!DB::val('SELECT 1 FROM resource_categories WHERE id = ?', [$categoryId])) fail('请选择正确的分类');
        if ($externalUrl !== '' && !preg_match('#^https?://#i', $externalUrl)) fail('外链地址需以 http(s):// 开头');

        // 发布身份：0 = 个人名义；>0 = 以某个已通过审核的组织名义
        $orgId = i_inp('orgId', 0);
        $org = null;
        if ($orgId > 0) {
            $org = Orgs::find($orgId);
            if (!$org || $org['status'] !== 'active') fail('所选组织不可用，请刷新后重试');
            if (!Orgs::canPublish($u, $org)) fail('你不是「' . $org['name'] . '」的成员，无法以该组织名义发布', 403);
        }

        // 每日投稿次数
        assert_daily_quota('resources', (int) $u['id'], Settings::int('limit.resource_per_day', 5), '投稿');

        // 敏感词
        $title = sensitive_filter($title);
        $summary = sensitive_filter($summary);
        $content = sensitive_filter($content);
        $changelog = $changelog !== '' ? sensitive_filter($changelog) : '';

        $filePath = null;
        $fileName = null;
        $fileSize = 0;
        $fileType = '';

        // 浏览器直传到对象存储后回传的对象键
        $objectKey = s_inp('objectKey', 300);
        $objectName = s_inp('objectName', 200);
        $objectSize = i_inp('objectSize', 0);

        if (!empty($_FILES['file']) && is_array($_FILES['file']) && ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            $f = $_FILES['file'];
            if ($f['error'] !== UPLOAD_ERR_OK) {
                $msg = match ($f['error']) {
                    UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE => '文件超过服务器上传限制（请检查 php.ini 的 upload_max_filesize / post_max_size）',
                    UPLOAD_ERR_PARTIAL => '文件上传中断，请重试',
                    UPLOAD_ERR_NO_TMP_DIR => '服务器缺少临时目录',
                    UPLOAD_ERR_CANT_WRITE => '服务器写入失败，请检查 uploads 目录权限',
                    default => '文件上传失败（错误码 ' . $f['error'] . '）',
                };
                fail($msg);
            }
            $maxMb = Settings::int('upload.max_mb', (int) ($GLOBALS['__cfg']['max_upload_mb'] ?? 50));
            if ($maxMb < 1) $maxMb = 1;
            if ($f['size'] > $maxMb * 1024 * 1024) fail("文件超过大小限制（最大 {$maxMb}MB）");

            $ext = safe_ext($f['name']);
            $allow = allowed_upload_ext();
            if (!in_array($ext, $allow, true)) {
                fail('不支持的文件类型：' . ($ext ?: '未知') . '（允许：' . implode(' / ', array_slice($allow, 0, 12)) . ' 等）');
            }

            $sub = 'files/' . date('Y-m');
            $dir = upload_dir($sub);
            if (!is_dir($dir) && !@mkdir($dir, 0755, true)) fail('上传目录不可写，请检查 uploads 权限', 500);

            $stored = random_name() . ($ext ? '.' . $ext : '');
            $dest = $dir . '/' . $stored;
            if (!@move_uploaded_file($f['tmp_name'], $dest)) fail('文件保存失败，请检查目录权限', 500);

            $filePath = $sub . '/' . $stored;
            $fileName = Storage::sanitizeFilename((string) $f['name'], 160);
            if ($fileName === '') $fileName = 'resource' . ($ext !== '' ? '.' . $ext : '');
            $fileSize = (int) $f['size'];
            $fileType = $ext;
            // 本地存储可直接由服务端计算 SHA-256，覆盖前端结果
            $hash = @hash_file('sha256', $dest);
            if (is_string($hash) && $hash !== '') $fileSha256 = $hash;
        }

        // 直传结果：文件已在对象存储里，这里只收对象键。
        // 注意必须放在"没有文件就报错"的校验之前 —— 否则直传成功的请求也会被拦下。
        if ($filePath === null && $objectKey !== '' && Storage::isRemote() && self::isRemoteKey($objectKey)) {
            $filePath = $objectKey;
            $fileName = $objectName !== '' ? Storage::sanitizeFilename($objectName, 160) : '';
            if ($fileName === '') $fileName = basename($objectKey);
            $fileSize = max(0, $objectSize);
            $fileType = safe_ext($objectKey);
        }

        // 本地文件、直传对象、外链，三者必须有其一
        if ($filePath === null && $externalUrl === '') {
            fail('请上传资源文件或填写外链地址');
        }

        $staff = is_staff($u);
        $auto = Settings::bool('resource.auto_approve');

        $status = ($staff || $auto) ? 'approved' : 'pending';

        $rid = DB::insert('resources', [
            'title'         => $title,
            'summary'       => $summary,
            'content'       => $content,
            'cover_image'   => $coverImage ?: null,
            'banner_image'  => $bannerImage ?: null,
            'demo_video'    => $demoVideo !== '' ? $demoVideo : null,
            'category_id'   => $categoryId,
            'user_id'       => (int) $u['id'],
            'org_id'        => $org ? (int) $org['id'] : null,
            'file_path'     => $filePath,
            'file_name'     => $fileName,
            'file_size'     => $fileSize,
            'file_type'     => $fileType,
            'file_sha256'   => $fileSha256 !== '' ? $fileSha256 : null,
            'changelog'     => $changelog !== '' ? $changelog : null,
            'mirror_urls'   => $mirrorUrls !== '' ? $mirrorUrls : null,
            'external_url'  => $externalUrl ?: null,
            'version'       => $version,
            'license'       => $license,
            'points'        => $points,
            'tags'          => $tags,
            'status'        => $status,
            'created_at'    => now_str(),
            'updated_at'    => now_str(),
        ]);

        if ($staff) {
            DB::exec('UPDATE resource_categories SET resource_count = resource_count + 1 WHERE id = ?', [$categoryId]);
            DB::exec('UPDATE users SET resource_count = resource_count + 1 WHERE id = ?', [(int) $u['id']]);
        } else {
            $staffRows = DB::all("SELECT id FROM users WHERE role IN ('admin','moderator') AND status = 'active'");
            $by = $org ? '「' . $org['name'] . '」' : $u['username'];
            foreach ($staffRows as $s) {
                notify((int) $s['id'], 'system', '新的资源投稿', $by . ' 投稿了《' . $title . '》', '/admin.html#resources');
            }
        }

        // @ 提及通知（正文里的 @用户名，最多提醒 8 人；作者本人自动跳过）
        notify_mentions($content, $u, '/resource.html?id=' . $rid, [], '资源');

        json_out([
            'id'      => $rid,
            'status'  => $status,
            'message' => $staff ? '发布成功' : '已提交审核，通过后将获得积分奖励',
        ], 201);
    }

    /** 编辑 */
    public static function update(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);
        if (!can_manage($u, (int) $r['user_id'])) fail('无权修改该资源', 403);

        $title = inp('title') !== null ? s_inp('title', 100) : $r['title'];
        $summary = inp('summary') !== null ? s_inp('summary', 300) : $r['summary'];
        $content = inp('content') !== null ? s_inp('content', 30000) : $r['content'];
        $points = inp('points') !== null ? max(0, min(999, i_inp('points', (int) $r['points']))) : (int) $r['points'];
        $categoryId = inp('categoryId') !== null ? i_inp('categoryId', (int) $r['category_id']) : (int) $r['category_id'];
        $tags = inp('tags') !== null ? s_inp('tags', 200) : $r['tags'];
        $coverImage = inp('coverImage') !== null
            ? self::normalizeImage((string) inp('coverImage'), '封面图')
            : (string) ($r['cover_image'] ?? '');
        $bannerImage = inp('bannerImage') !== null
            ? self::normalizeImage((string) inp('bannerImage'), '横幅图')
            : (string) ($r['banner_image'] ?? '');
        $version = inp('version') !== null ? s_inp('version', 50) : (string) ($r['version'] ?? '');
        $license = inp('license') !== null ? s_inp('license', 80) : (string) ($r['license'] ?? '');
        $externalUrl = inp('externalUrl') !== null
            ? trim(s_inp('externalUrl', 500))
            : (string) ($r['external_url'] ?? '');

        if (mb_strlen($title, 'UTF-8') < 4) fail('标题至少 4 个字');

        $data = [
            'title'       => $title,
            'summary'     => $summary,
            'content'     => $content,
            'cover_image'  => $coverImage ?: null,
            'banner_image' => $bannerImage ?: null,
            'points'      => $points,
            'category_id' => $categoryId,
            'tags'        => $tags,
            'version'     => $version !== '' ? $version : null,
            'license'     => $license !== '' ? $license : null,
            'external_url' => $externalUrl !== '' ? $externalUrl : null,
            'updated_at'  => now_str(),
        ];
        if (inp('changelog') !== null) {
            $ch = sensitive_filter(s_inp('changelog', 10000));
            $data['changelog'] = $ch !== '' ? $ch : null;
        }
        if (inp('mirrorUrls') !== null) {
            try {
                $mu = normalize_mirror_urls((string) inp('mirrorUrls'));
            } catch (Throwable $e) {
                fail($e->getMessage());
            }
            $data['mirror_urls'] = $mu !== '' ? $mu : null;
        }
        if (inp('demoVideo') !== null) {
            $dv = self::normalizeVideoList((string) inp('demoVideo'), '演示视频');
            $data['demo_video'] = $dv !== '' ? $dv : null;
        }
        if (inp('commentsLocked') !== null) {
            $data['comments_locked'] = b_inp('commentsLocked') ? 1 : 0;
        }

        // 相对旧记录找出真正变化的字段；实质更新字段由 ResourceSubscriptions 判定并通知订阅者
        $changed = [];
        foreach ($data as $field => $value) {
            if ($field === 'updated_at') continue;
            $oldVal = $r[$field] ?? null;
            if (in_array($field, ['points', 'category_id', 'comments_locked'], true)) {
                if ((int) $oldVal !== (int) $value) $changed[] = $field;
            } elseif ((string) ($oldVal ?? '') !== (string) ($value ?? '')) {
                $changed[] = $field;
            }
        }
        // 仅切换「关闭评论」不改变资源「更新于」时间，也不算更新通知
        if ($changed === ['comments_locked']) unset($data['updated_at']);

        DB::update('resources', $data, 'id = ?', [$id]);

        $notify = ResourceSubscriptions::onResourceUpdated($r, array_merge($r, $data), $changed, (int) $u['id']);

        json_out([
            'ok'           => true,
            'notified'     => (int) ($notify['notified'] ?? 0),
            'updateId'     => (int) ($notify['updateId'] ?? 0),
            'notifiedSite' => (int) ($notify['notifiedSite'] ?? 0),
            'queuedMail'   => (int) ($notify['queuedMail'] ?? 0),
        ]);
    }

    /** 删除 */
    public static function destroy(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one('SELECT * FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);
        if (!can_manage($u, (int) $r['user_id'])) fail('无权删除该资源', 403);

        self::purge($r);
        json_out(['ok' => true]);
    }

    /** 删除资源及其关联数据与文件 */
    public static function purge(array $r): void
    {
        $id = (int) $r['id'];
        if (!empty($r['file_path'])) {
            // 本地文件或对象存储对象（直传的文件在远端，只 unlink 会留下孤儿）
            Storage::deleteByPath($r['file_path']);
        }
        DB::exec('DELETE FROM resource_comments WHERE resource_id = ?', [$id]);
        DB::exec('DELETE FROM downloads WHERE resource_id = ?', [$id]);
        DownloadStats::purge('resource', $id);
        ViewStats::purge('resource', $id);
        DB::exec('DELETE FROM favorites WHERE resource_id = ?', [$id]);
        ResourceSubscriptions::purgeResource($id);
        DB::exec("DELETE FROM likes WHERE target_type = 'resource' AND target_id = ?", [$id]);
        DB::exec('DELETE FROM resources WHERE id = ?', [$id]);
        DB::exec('UPDATE resource_categories SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['category_id']]);
        DB::exec('UPDATE users SET resource_count = CASE WHEN resource_count > 0 THEN resource_count - 1 ELSE 0 END WHERE id = ?', [(int) $r['user_id']]);
    }

    /** 点赞 */
    public static function like(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $id = (int) ($p['id'] ?? 0);
        $r = DB::one("SELECT id, user_id, title FROM resources WHERE id = ? AND status = 'approved'", [$id]);
        if (!$r) fail('资源不存在', 404);

        $exists = DB::one("SELECT id FROM likes WHERE user_id = ? AND target_type = 'resource' AND target_id = ?", [$uid, $id]);
        if ($exists) {
            DB::exec('DELETE FROM likes WHERE id = ?', [(int) $exists['id']]);
            DB::exec('UPDATE resources SET like_count = CASE WHEN like_count > 0 THEN like_count - 1 ELSE 0 END WHERE id = ?', [$id]);
            $liked = false;
        } else {
            DB::insert('likes', ['user_id' => $uid, 'target_type' => 'resource', 'target_id' => $id, 'created_at' => now_str()]);
            DB::exec('UPDATE resources SET like_count = like_count + 1 WHERE id = ?', [$id]);
            $liked = true;
            if ((int) $r['user_id'] !== $uid) {
                add_points((int) $r['user_id'], pts('like', 2), '资源被点赞');
                notify((int) $r['user_id'], 'like', '你的资源收到了新点赞', '《' . $r['title'] . '》', '/resource.html?id=' . $id, $uid, true);
            }
        }
        $count = (int) DB::val('SELECT like_count FROM resources WHERE id = ?', [$id]);
        json_out(['liked' => $liked, 'count' => $count]);
    }

    /** 收藏 */
    public static function favorite(array $p): void
    {
        require_installed();
        $u = require_login();
        $uid = (int) $u['id'];
        $id = (int) ($p['id'] ?? 0);
        if (!DB::val('SELECT 1 FROM resources WHERE id = ?', [$id])) fail('资源不存在', 404);

        $exists = DB::val('SELECT 1 FROM favorites WHERE user_id = ? AND resource_id = ?', [$uid, $id]);
        if ($exists) {
            DB::exec('DELETE FROM favorites WHERE user_id = ? AND resource_id = ?', [$uid, $id]);
            json_out(['favorited' => false]);
        }
        DB::insert('favorites', ['user_id' => $uid, 'resource_id' => $id, 'created_at' => now_str()]);
        json_out(['favorited' => true]);
    }

    /** 发表评论 */
    public static function commentCreate(array $p): void
    {
        require_installed();
        $u = require_login();
        $id = (int) ($p['id'] ?? 0);
        $content = s_inp('content', 2000);
        $images = comment_images_from_input();
        if (mb_strlen($content, 'UTF-8') < 2 && !$images) fail('评论内容太短');

        $content = sensitive_filter($content);

        $r = DB::one('SELECT id, user_id, title, comments_locked FROM resources WHERE id = ?', [$id]);
        if (!$r) fail('资源不存在', 404);
        if (!empty($r['comments_locked']) && !is_staff($u)) {
            fail('作者已关闭该资源的评论，暂时无法发表评论与评分', 403);
        }

        assert_daily_quota('resource_comments', (int) $u['id'], Settings::int('limit.comment_per_day', 50), '评论');

        $rating = null;
        $rawRating = i_inp('rating', 0);
        if ($rawRating > 0) $rating = max(1, min(5, $rawRating));

        $cid = DB::insert('resource_comments', [
            'resource_id' => $id,
            'user_id'     => (int) $u['id'],
            'content'     => $content,
            'images'      => comment_images_encode($images),
            'rating'      => $rating,
            'status'      => 'visible',
            'created_at'  => now_str(),
        ]);

        DB::exec('UPDATE resources SET comment_count = comment_count + 1 WHERE id = ?', [$id]);
        if ($rating) {
            DB::exec('UPDATE resources SET rating_sum = rating_sum + ?, rating_count = rating_count + 1 WHERE id = ?', [$rating, $id]);
        }
        $summary = trim($content) !== '' ? mb_substr($content, 0, 40, 'UTF-8') : '[图片]';
        $commentLink = '/resource.html?id=' . $id . '#comment-' . (int) $cid;
        if ((int) $r['user_id'] !== (int) $u['id']) {
            notify((int) $r['user_id'], 'comment', '你的资源收到新评论', $u['username'] . '：' . $summary, $commentLink, (int) $u['id']);
        }
        // 评论区里 @ 到的人：显式 @ 必须进「@我的」通知，即使对方是资源作者也不跳过
        notify_mentions($content, $u, $commentLink, [], '资源评论');

        json_out([
            'id'        => $cid,
            'content'   => $content,
            'images'    => comment_images_view(comment_images_encode($images)),
            'rating'    => $rating,
            'createdAt' => now_str(),
        ], 201);
    }

    /** 删除评论 */
    public static function commentDelete(array $p): void
    {
        require_installed();
        $u = require_login();
        $cid = (int) ($p['cid'] ?? 0);
        $c = DB::one('SELECT * FROM resource_comments WHERE id = ?', [$cid]);
        if (!$c) fail('评论不存在', 404);
        if (!can_manage($u, (int) $c['user_id'])) fail('无权删除', 403);

        DB::exec("UPDATE resource_comments SET status = 'hidden' WHERE id = ?", [$cid]);
        DB::exec('UPDATE resources SET comment_count = CASE WHEN comment_count > 0 THEN comment_count - 1 ELSE 0 END WHERE id = ?', [(int) $c['resource_id']]);
        if ($c['rating']) {
            DB::exec('UPDATE resources SET rating_sum = CASE WHEN rating_sum >= ? THEN rating_sum - ? ELSE 0 END, rating_count = CASE WHEN rating_count > 0 THEN rating_count - 1 ELSE 0 END WHERE id = ?',
                [(int) $c['rating'], (int) $c['rating'], (int) $c['resource_id']]);
        }
        json_out(['ok' => true]);
    }
}
