<?php
/**
 * 上传文件清单：本地 uploads/ + 对象存储对象 + 数据库引用映射
 *
 * 用途：后台「上传文件」页需要看到用户上传的全部文件（头像、组织图、资源封面/横幅、
 * 资源文件、帖子/回复/评论图片、私信图片、站点素材等），而不是只看某一个目录。
 * 每个条目会附带它被哪些内容引用；被使用中的内容引用（active ref）的文件不允许直接删除，
 * 未引用（含仅被已删除内容引用）的文件可由管理员在后台清理。
 */
class UploadInventory
{
    public const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg'];

    public const SOURCE_LABELS = [
        'reply'    => '帖子回复图片',
        'comment'  => '资源评论图片',
        'topic'    => '帖子正文图片',
        'resource' => '资源图片与文件',
        'dm'       => '私信图片',
        'avatar'   => '用户头像',
        'org'      => '组织头像/封面',
        'asset'    => '站点素材',
        'other'    => '其他/未归类',
    ];

    /** 把任意入库路径规范为 uploads 下的相对路径或对象键；外链返回空串 */
    public static function cleanPath($raw): string
    {
        $p = trim((string) $raw);
        if ($p === '' || preg_match('~^(https?:)?//~i', $p)) return '';
        $p = str_replace('\\', '/', $p);
        $p = preg_replace('~[?#].*$~', '', $p);
        $p = ltrim((string) $p, '/');
        if (str_starts_with($p, 'uploads/')) $p = substr($p, 8);
        if ($p === '' || str_contains($p, '..') || str_contains($p, "\0")) return '';
        $p = preg_replace('~/{2,}~', '/', $p);
        return (string) $p;
    }

    public static function isImagePath(string $path): bool
    {
        return in_array(strtolower(pathinfo($path, PATHINFO_EXTENSION)), self::IMAGE_EXT, true);
    }

    /** 把相对路径转成可放进 URL 的形式（逐段编码） */
    public static function encodePath(string $path): string
    {
        return implode('/', array_map('rawurlencode', explode('/', $path)));
    }

    private static function remoteCacheFile(): string
    {
        return storage_path('cache') . '/admin_uploads_remote.json';
    }

    public static function clearRemoteCache(): void
    {
        $f = self::remoteCacheFile();
        if (is_file($f)) @unlink($f);
    }

    /** 列出某个路径的引用（含 inactive，用于删除前判断与展示） */
    public static function referencesFor(string $path): array
    {
        $refs = self::references();
        return $refs[$path] ?? [];
    }

    /* ============================================================
       构建清单
       ============================================================ */

    public static function build(bool $refresh = false): array
    {
        $refs = self::references();
        $entries = [];

        // 1) 本地 uploads/ 扫描
        $root = realpath(ROOT . '/uploads');
        if ($root && is_dir($root)) {
            try {
                $it = new RecursiveIteratorIterator(
                    new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)
                );
                foreach ($it as $f) {
                    if (!$f->isFile()) continue;
                    $abs = $f->getPathname();
                    $rel = str_replace('\\', '/', substr($abs, strlen($root) + 1));
                    $base = basename($rel);
                    if ($base === '.htaccess' || str_starts_with($base, '.')) continue;
                    $entries['local|' . $rel] = [
                        'path'    => $rel,
                        'storage' => 'local',
                        'size'    => (int) $f->getSize(),
                        'mtime'   => (int) $f->getMTime(),
                        'missing' => false,
                        'unverified' => false,
                    ];
                }
            } catch (Throwable $e) {
                app_log('upload inventory local scan failed: ' . $e->getMessage());
            }
        }

        // 2) 对象存储对象列举（短缓存，避免每次进页面都请求云存储）
        $remoteMeta = [
            'enabled'    => Storage::isRemote(),
            'ready'      => false,
            'error'      => '',
            'truncated'  => false,
            'cached'     => false,
            'checkedAt'  => 0,
            'count'      => 0,
            'note'       => '',
        ];
        $remoteListOk = false;
        if (Storage::isRemote() && Storage::ready()) {
            $remoteMeta['ready'] = true;
            $cacheFile = self::remoteCacheFile();
            $data = null;
            if (!$refresh && is_file($cacheFile) && (time() - (int) filemtime($cacheFile)) < 300) {
                $decoded = json_decode((string) @file_get_contents($cacheFile), true);
                if (is_array($decoded)) {
                    $data = $decoded;
                    $remoteMeta['cached'] = true;
                }
            }
            if (!is_array($data)) {
                try {
                    $res = Storage::listAllObjects(3, 1000);
                    $data = [
                        'at'        => time(),
                        'ok'        => !empty($res['ok']),
                        'error'     => (string) ($res['error'] ?? ''),
                        'truncated' => !empty($res['truncated']),
                        'objects'   => is_array($res['objects'] ?? null) ? $res['objects'] : [],
                    ];
                } catch (Throwable $e) {
                    $data = ['at' => time(), 'ok' => false, 'error' => $e->getMessage(), 'truncated' => false, 'objects' => []];
                }
                @file_put_contents($cacheFile, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            }
            $remoteListOk = !empty($data['ok']);
            if ($remoteListOk) {
                foreach (($data['objects'] ?? []) as $o) {
                    $key = self::cleanPath((string) ($o['key'] ?? ''));
                    if ($key === '' || str_ends_with($key, '/')) continue;
                    $entries['remote|' . $key] = [
                        'path'    => $key,
                        'storage' => 'remote',
                        'size'    => (int) ($o['size'] ?? 0),
                        'mtime'   => isset($o['mtime']) && $o['mtime'] ? (int) $o['mtime'] : null,
                        'missing' => false,
                        'unverified' => false,
                    ];
                }
            }
            $remoteMeta['error'] = (string) ($data['error'] ?? '');
            $remoteMeta['truncated'] = !empty($data['truncated']);
            $remoteMeta['checkedAt'] = (int) ($data['at'] ?? 0);
            $remoteMeta['count'] = (int) count($data['objects'] ?? []);
            if (!$remoteListOk) $remoteMeta['note'] = '对象存储列举失败，仅显示数据库已引用的对象';
            elseif ($remoteMeta['truncated']) $remoteMeta['note'] = '对象较多，仅列举了前 3000 个对象';
        }

        // 3) 数据库引用了但本地/远端清单里都没有的路径（缺失文件也要能看出来）
        foreach ($refs as $path => $list) {
            if (isset($entries['local|' . $path]) || isset($entries['remote|' . $path])) continue;
            $storage = (Storage::isRemote() && Storage::isRemoteKey($path)) ? 'remote' : 'local';
            $confirmedMissing = $storage === 'local' || $remoteListOk;
            $entries[$storage . '|' . $path] = [
                'path'       => $path,
                'storage'    => $storage,
                'size'       => 0,
                'mtime'      => null,
                'missing'    => $confirmedMissing,
                'unverified' => !$confirmedMissing,
            ];
        }

        // 4) 补全引用与派生字段
        $items = [];
        $summary = [
            'total' => 0, 'size' => 0, 'localSize' => 0, 'remoteSize' => 0,
            'protected' => 0, 'orphan' => 0, 'missing' => 0, 'images' => 0,
        ];
        foreach ($entries as $key => $e) {
            $path = $e['path'];
            $storage = $e['storage'];
            $list = $refs[$path] ?? [];
            $active = 0;
            $sources = [];
            $outRefs = [];
            foreach ($list as $r) {
                $r['active'] = !empty($r['active']);
                if ($r['active']) $active++;
                $src = (string) ($r['source'] ?? 'other');
                if (!isset(self::SOURCE_LABELS[$src])) $src = 'other';
                $r['source'] = $src;
                $sources[$src] = true;
                $outRefs[] = $r;
            }
            if (!$outRefs) $sources[self::defaultSource($path)] = true;
            $isImage = self::isImagePath($path);
            $ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
            $item = [
                'id'             => $storage . '|' . $path,
                'path'           => $path,
                'storage'        => $storage,
                'storageLabel'   => $storage === 'remote' ? '对象存储' : '本地',
                'ext'            => $ext,
                'isImage'        => $isImage,
                'size'           => (int) $e['size'],
                'mtime'          => $e['mtime'] ?? null,
                'updatedAt'      => !empty($e['mtime']) ? date('Y-m-d H:i:s', (int) $e['mtime']) : '',
                'missing'        => !empty($e['missing']),
                'unverified'     => !empty($e['unverified']),
                'protected'      => $active > 0,
                'activeRefCount' => $active,
                'refs'           => $outRefs,
                'sources'        => array_keys($sources),
                'sourceLabels'   => array_map(static fn($s) => self::SOURCE_LABELS[$s] ?? '其他/未归类', array_keys($sources)),
            ];
            $item['previewUrl'] = $isImage ? self::previewUrl($path, $storage, $isImage) : '';
            $item['downloadUrl'] = apiUrl('/api/admin/uploads/file?path=' . $path . '&storage=' . $storage . '&download=1');
            $items[] = $item;

            $summary['total']++;
            $summary['size'] += $item['size'];
            if ($storage === 'remote') $summary['remoteSize'] += $item['size'];
            else $summary['localSize'] += $item['size'];
            if ($item['protected']) $summary['protected']++;
            else $summary['orphan']++;
            if ($item['missing']) $summary['missing']++;
            if ($isImage) $summary['images']++;
        }

        // 按时间倒序（无时间/缺失的排最后），同时间按路径
        usort($items, static function ($a, $b) {
            $ta = (int) ($a['mtime'] ?? 0);
            $tb = (int) ($b['mtime'] ?? 0);
            if ($ta !== $tb) return $tb <=> $ta;
            return strcmp($a['path'], $b['path']);
        });

        return [
            'items'   => $items,
            'summary' => $summary,
            'remote'  => $remoteMeta,
        ];
    }

    private static function defaultSource(string $path): string
    {
        $top = explode('/', $path)[0] ?? '';
        return match ($top) {
            'avatars'             => 'avatar',
            'orgs'                => 'org',
            'files'               => 'resource',
            'icons', 'stickers', 'backs', 'appearance' => 'asset',
            default               => 'other',
        };
    }

    private static function previewUrl(string $path, string $storage, bool $isImage): string
    {
        if (!$isImage) return '';
        // 本地除 uploads/files/（.htaccess 禁止直接访问）外都走静态地址，减少 PHP 请求
        if ($storage === 'local' && !str_starts_with($path, 'files/')) {
            return 'uploads/' . self::encodePath($path);
        }
        if ($storage === 'remote' && Storage::isImageKey($path)) {
            return UploadController::imageUrl($path);
        }
        return apiUrl('/api/admin/uploads/file?path=' . $path . '&storage=' . $storage);
    }

    /* ============================================================
       引用收集
       ============================================================ */

    private static function references(): array
    {
        $refs = [];
        $add = static function ($rawPath, array $ref) use (&$refs): void {
            $path = self::cleanPath((string) $rawPath);
            if ($path === '') return;
            $ref += ['source' => 'other', 'label' => '', 'title' => '', 'link' => '', 'active' => true];
            $src = (string) $ref['source'];
            if (!isset(self::SOURCE_LABELS[$src])) $ref['source'] = $src = 'other';
            $k = $src . '|' . $ref['label'] . '|' . $ref['title'] . '|' . $ref['link'] . '|' . (!empty($ref['active']) ? '1' : '0');
            if (!isset($refs[$path])) $refs[$path] = [];
            if (!isset($refs[$path][$k])) $refs[$path][$k] = $ref;
        };

        $safeAll = static function (string $sql, array $params = []): array {
            try {
                return DB::all($sql, $params);
            } catch (Throwable $e) {
                return [];
            }
        };

        // 用户头像
        foreach ($safeAll("SELECT id, username, avatar FROM users WHERE avatar IS NOT NULL AND avatar <> ''") as $u) {
            $add($u['avatar'], [
                'source' => 'avatar',
                'label'  => '用户头像',
                'title'  => '@' . (string) $u['username'],
                'link'   => 'user.html?u=' . rawurlencode((string) $u['username']),
                'active' => true,
            ]);
        }

        // 组织头像 / 封面
        foreach ($safeAll("SELECT id, slug, name, avatar, cover FROM orgs WHERE (avatar IS NOT NULL AND avatar <> '') OR (cover IS NOT NULL AND cover <> '')") as $o) {
            if (!empty($o['avatar'])) {
                $add($o['avatar'], [
                    'source' => 'org', 'label' => '组织头像', 'title' => (string) $o['name'],
                    'link' => 'org.html?o=' . rawurlencode((string) $o['slug']), 'active' => true,
                ]);
            }
            if (!empty($o['cover'])) {
                $add($o['cover'], [
                    'source' => 'org', 'label' => '组织封面', 'title' => (string) $o['name'],
                    'link' => 'org.html?o=' . rawurlencode((string) $o['slug']), 'active' => true,
                ]);
            }
        }

        // 资源封面 / 横幅 / 上传文件 / 正文图片
        foreach ($safeAll('SELECT id, title, status, cover_image, banner_image, file_path, content FROM resources') as $r) {
            $rid = (int) $r['id'];
            $title = (string) $r['title'];
            $link = 'resource.html?id=' . $rid;
            if (!empty($r['cover_image'])) {
                $add($r['cover_image'], ['source' => 'resource', 'label' => '资源封面', 'title' => $title, 'link' => $link, 'active' => true]);
            }
            if (!empty($r['banner_image'])) {
                $add($r['banner_image'], ['source' => 'resource', 'label' => '资源横幅', 'title' => $title, 'link' => $link, 'active' => true]);
            }
            if (!empty($r['file_path'])) {
                $add($r['file_path'], ['source' => 'resource', 'label' => '资源文件', 'title' => $title, 'link' => $link, 'active' => true]);
            }
            foreach (self::extractMediaPaths((string) ($r['content'] ?? '')) as $p) {
                $add($p, ['source' => 'resource', 'label' => '资源正文图片', 'title' => $title, 'link' => $link, 'active' => true]);
            }
        }

        // 帖子正文
        foreach ($safeAll('SELECT id, title, status, content FROM topics') as $t) {
            $tid = (int) $t['id'];
            foreach (self::extractMediaPaths((string) ($t['content'] ?? '')) as $p) {
                $add($p, ['source' => 'topic', 'label' => '帖子正文图片', 'title' => (string) $t['title'], 'link' => 'post.html?id=' . $tid, 'active' => (string) $t['status'] !== 'deleted']);
            }
        }

        // 帖子回复（附件 images + 正文图片）
        foreach ($safeAll('SELECT r.id, r.topic_id, r.floor, r.images, r.status, r.content, t.title AS topic_title
                           FROM replies r LEFT JOIN topics t ON t.id = r.topic_id') as $r) {
            $active = (string) ($r['status'] ?? 'visible') !== 'deleted';
            $label = '帖子回复 #' . (int) $r['id'] . (!empty($r['floor']) ? ' · ' . (int) $r['floor'] . '楼' : '');
            $link = 'post.html?id=' . (int) $r['topic_id'] . (!empty($r['floor']) ? '#floor-' . (int) $r['floor'] : '');
            foreach (comment_images_parse($r['images'] ?? '') as $p) {
                $add($p, ['source' => 'reply', 'label' => $label, 'title' => (string) ($r['topic_title'] ?? ''), 'link' => $link, 'active' => $active]);
            }
            foreach (self::extractMediaPaths((string) ($r['content'] ?? '')) as $p) {
                $add($p, ['source' => 'reply', 'label' => $label . ' 正文', 'title' => (string) ($r['topic_title'] ?? ''), 'link' => $link, 'active' => $active]);
            }
        }

        // 资源评论（附件 images + 正文图片）
        foreach ($safeAll('SELECT c.id, c.resource_id, c.images, c.status, c.content, r.title AS resource_title
                           FROM resource_comments c LEFT JOIN resources r ON r.id = c.resource_id') as $c) {
            $active = (string) ($c['status'] ?? 'visible') !== 'deleted';
            $label = '资源评论 #' . (int) $c['id'];
            $link = 'resource.html?id=' . (int) $c['resource_id'] . '#comment-' . (int) $c['id'];
            foreach (comment_images_parse($c['images'] ?? '') as $p) {
                $add($p, ['source' => 'comment', 'label' => $label, 'title' => (string) ($c['resource_title'] ?? ''), 'link' => $link, 'active' => $active]);
            }
            foreach (self::extractMediaPaths((string) ($c['content'] ?? '')) as $p) {
                $add($p, ['source' => 'comment', 'label' => $label . ' 正文', 'title' => (string) ($c['resource_title'] ?? ''), 'link' => $link, 'active' => $active]);
            }
        }

        // 私信图片
        foreach ($safeAll("SELECT id, image_key, status FROM messages WHERE image_key IS NOT NULL AND image_key <> ''") as $m) {
            $st = (string) ($m['status'] ?? 'visible');
            $add($m['image_key'], [
                'source' => 'dm', 'label' => '私信消息 #' . (int) $m['id'], 'title' => '',
                'link' => '#dm', 'active' => $st !== 'recalled' && $st !== 'deleted',
            ]);
        }

        // 页面 / 公告正文图片（站点内容）
        foreach ($safeAll('SELECT id, title, content FROM pages') as $pg) {
            foreach (self::extractMediaPaths((string) ($pg['content'] ?? '')) as $p) {
                $add($p, ['source' => 'asset', 'label' => '页面内容图片', 'title' => (string) $pg['title'], 'link' => '#pages', 'active' => true]);
            }
        }
        foreach ($safeAll('SELECT id, title, content FROM announcements') as $an) {
            foreach (self::extractMediaPaths((string) ($an['content'] ?? '')) as $p) {
                $add($p, ['source' => 'asset', 'label' => '公告内容图片', 'title' => (string) $an['title'], 'link' => '#announcements', 'active' => true]);
            }
        }

        // 图标库上传图片
        foreach ($safeAll("SELECT id, name, label, payload FROM icon_library WHERE kind = 'image'") as $ic) {
            $add($ic['payload'], ['source' => 'asset', 'label' => '自定义图标', 'title' => (string) ($ic['label'] ?: $ic['name']), 'link' => '#assets', 'active' => true]);
        }
        // 表情包
        foreach ($safeAll('SELECT id, name, label, url FROM stickers') as $st) {
            $add($st['url'], ['source' => 'asset', 'label' => '表情包', 'title' => (string) ($st['label'] ?: $st['name']), 'link' => '#assets', 'active' => true]);
        }
        // 自定义卡片背景包
        foreach ($safeAll('SELECT id, name, label, bg, cut FROM background_packs') as $bg) {
            $title = (string) ($bg['label'] ?: $bg['name']);
            $add($bg['bg'], ['source' => 'asset', 'label' => '卡片背景图', 'title' => $title, 'link' => '#assets', 'active' => true]);
            if (!empty($bg['cut'])) $add($bg['cut'], ['source' => 'asset', 'label' => '卡片人物抠像', 'title' => $title, 'link' => '#assets', 'active' => true]);
        }
        // VCS 庆典包
        foreach ($safeAll('SELECT id, title, object_key FROM vcs_packages') as $v) {
            $add($v['object_key'], ['source' => 'asset', 'label' => 'VCS 庆典包', 'title' => (string) $v['title'], 'link' => '#vcs', 'active' => true]);
        }
        // 设置里保存的本站上传路径（如外观 hero 背景 uploads/appearance/...）
        foreach ($safeAll("SELECT skey, svalue FROM settings WHERE svalue LIKE '%uploads/%'") as $s) {
            foreach (self::extractMediaPaths((string) $s['svalue']) as $p) {
                $add($p, ['source' => 'asset', 'label' => '站点外观素材', 'title' => (string) $s['skey'], 'link' => '#settings', 'active' => true]);
            }
        }

        // 去掉每条引用的临时 key 包裹
        $out = [];
        foreach ($refs as $path => $list) $out[$path] = array_values($list);
        return $out;
    }

    /** 从正文（Markdown/HTML）里提取站内上传图片 / uploads 路径 */
    private static function extractMediaPaths(string $text): array
    {
        if ($text === '') return [];
        $out = [];
        if (preg_match_all('~(?<![A-Za-z0-9_./-])(images/\d{4}-\d{2}/[a-f0-9]{24}\.(?:png|jpe?g|webp|gif|avif))~i', $text, $m)) {
            foreach ($m[1] as $k) $out[$k] = true;
        }
        if (preg_match_all('~uploads/([A-Za-z0-9_\-]+(?:/[A-Za-z0-9_.\-]+)+\.(?:png|jpe?g|webp|gif|avif|svg|zip|rar|7z|pdf|txt|md))~i', $text, $m2)) {
            foreach ($m2[1] as $k) $out[$k] = true;
        }
        return array_keys($out);
    }
}
