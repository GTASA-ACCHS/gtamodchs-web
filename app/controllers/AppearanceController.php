<?php
/**
 * 外观配置接口
 *
 * site/appearance      前台读取（公开，只读）
 * admin/appearance     后台读写
 * admin/appearance/presets  预设列表
 * admin/appearance/cursor   上传自定义鼠标指针（file=成品 PNG，src=原始图）
 * admin/appearance/cursor-zip 上传 ZIP 压缩包导入指针（按文件名自动识别箭头/手型）
 * admin/appearance/cursor-library/rename  重命名指针库条目
 * admin/appearance/cursor-library/delete  删除指针库条目（含磁盘文件）
 */
class AppearanceController
{
    /** 前台读取 */
    public static function show(array $p): void
    {
        header('Cache-Control: public, max-age=30');
        json_out(Appearance::get());
    }

    /** 后台读取（带预设列表） */
    public static function adminGet(array $p): void
    {
        require_admin();
        $presets = [];
        foreach (Appearance::PRESETS as $id => $item) {
            $presets[] = [
                'id'     => $id,
                'name'   => $item['name'],
                'desc'   => $item['desc'],
                'colors' => $item['colors'],
            ];
        }
        $cursorStyles = [];
        foreach (Appearance::CURSOR_STYLES as $cid => $item) {
            $cursorStyles[] = ['id' => $cid, 'name' => $item['name'], 'desc' => $item['desc']];
        }
        json_out([
            'ok'      => true,
            'config'  => Appearance::get(),
            'presets' => $presets,
            'defaults' => Appearance::DEFAULTS,
            'cursor'  => ['styles' => $cursorStyles, 'sizes' => Appearance::CURSOR_SIZES],
        ]);
    }

    /** 后台保存 */
    public static function adminSave(array $p): void
    {
        require_admin();

        $input = inp('config', []);
        if (!is_array($input)) fail('配置格式不正确');

        $cfg = Appearance::save($input);
        audit_log('appearance.save', '', '预设：' . ($cfg['preset'] ?? ''));

        json_out(['ok' => true, 'message' => '外观已保存', 'config' => $cfg]);
    }

    /** 恢复默认 */
    public static function adminReset(array $p): void
    {
        require_admin();
        $cfg = Appearance::save(Appearance::DEFAULTS);
        audit_log('appearance.reset', '', '恢复默认外观');
        json_out(['ok' => true, 'message' => '已恢复默认外观', 'config' => $cfg]);
    }

    /** 背景图上传 */
    public static function uploadHero(array $p): void
    {
        require_admin();

        if (empty($_FILES['file'])) fail('没有收到文件');
        $f = $_FILES['file'];
        if (($f['error'] ?? 0) !== UPLOAD_ERR_OK) fail('上传失败（错误码 ' . ($f['error'] ?? '?') . '）');
        if (($f['size'] ?? 0) > 60 * 1024 * 1024) fail('背景图不要超过 60MB');

        $ext = safe_ext($f['name']);
        if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp', 'avif'], true)) {
            fail('只支持 jpg / png / webp / avif');
        }

        // 必须是图片，防止伪装成图片的脚本
        $info = @getimagesize($f['tmp_name']);
        if (!$info) fail('这个文件不是有效图片');

        $dir = ROOT . '/uploads/appearance';
        if (!is_dir($dir)) @mkdir($dir, 0755, true);

        $name = 'hero-' . date('YmdHis') . '-' . bin2hex(random_bytes(3)) . '.' . $ext;
        if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) {
            fail('保存失败，请检查 storage 目录权限');
        }

        // 清掉旧图，只留一张
        foreach (glob($dir . '/hero-*') ?: [] as $old) {
            if (basename($old) !== $name) @unlink($old);
        }

        $rel = 'uploads/appearance/' . $name;
        json_out(['ok' => true, 'path' => $rel, 'url' => $rel]);
    }

    /** 上传自定义指针成品（file=按当前尺寸缩放好的 PNG；src=原始图可选；id=更新已有条目，留空则新建一组） */
    public static function uploadCursor(array $p): void
    {
        require_admin();

        $type = (string) inp('type', '');
        if (!in_array($type, ['default', 'pointer'], true)) fail('指针类型不正确');
        if (empty($_FILES['file'])) fail('没有收到指针文件');
        $f = $_FILES['file'];
        if (($f['error'] ?? 0) !== UPLOAD_ERR_OK) fail('上传失败（错误码 ' . ($f['error'] ?? '?') . '）');
        if (($f['size'] ?? 0) > 256 * 1024) fail('指针文件不要超过 256KB');

        $info = @getimagesize($f['tmp_name']);
        if (!$info || ($info[2] ?? 0) !== IMAGETYPE_PNG) fail('指针文件必须是 PNG 图片');
        $w = (int) $info[0];
        $h = (int) $info[1];
        if ($w !== $h || $w < 16 || $w > 32) fail('指针尺寸需为 16–32px 的正方形（推荐 20/24/28/32）');

        // 可选源图：保留下来，方便后台切换尺寸时重新缩放
        $srcInfo = null;
        if (!empty($_FILES['src']) && ($_FILES['src']['error'] ?? 0) === UPLOAD_ERR_OK) {
            $sf = $_FILES['src'];
            if (($sf['size'] ?? 0) <= 2 * 1024 * 1024) {
                $si = @getimagesize($sf['tmp_name']);
                $map = [IMAGETYPE_PNG => 'png', IMAGETYPE_JPEG => 'jpg', IMAGETYPE_WEBP => 'webp'];
                if ($si && isset($map[$si[2] ?? 0]) && (int) $si[0] <= 1024 && (int) $si[1] <= 1024) {
                    $srcInfo = ['tmp' => $sf['tmp_name'], 'ext' => $map[$si[2]]];
                }
            }
        }

        $cfg = Appearance::get();
        $lib = Appearance::sanitizeCustoms($cfg['cursor']['customs'] ?? []);
        $id = trim((string) inp('id', ''));
        $entry = null;
        if ($id !== '') {
            foreach ($lib as $it) {
                if ($it['id'] === $id) { $entry = $it; break; }
            }
            if (!$entry) fail('指针条目不存在或已被删除，请刷新后台后重试');
        }

        // 新建一组：空库或用单图首次上传时，另一侧先用当前内置风格/尺寸的图占位，之后可单独替换
        if ($entry === null) {
            $seedStyle = (string) inp('style', 'hard');
            if (!isset(Appearance::CURSOR_STYLES[$seedStyle])) $seedStyle = 'hard';
            $seedSize = (int) inp('size', 24);
            if (!in_array($seedSize, Appearance::CURSOR_SIZES, true)) $seedSize = 24;
            $other = $type === 'default' ? 'pointer' : 'default';
            $seed = ROOT . '/assets/cursors/' . $seedStyle . '-' . $other . '-' . $seedSize . '.png';
            if (!is_file($seed)) fail('内置指针素材缺失，无法创建占位图');

            $id = Appearance::genCustomId($lib);
            $dirRel = Appearance::CUSTOMS_DIR . '/' . $id;
            $dir = ROOT . '/' . $dirRel;
            if (!is_dir($dir) && !@mkdir($dir, 0755, true)) fail('保存失败，请检查 uploads 目录权限');

            $cleanup = static function () use ($dir): void {
                foreach (glob($dir . '/*') ?: [] as $ff) {
                    if (is_file($ff)) @unlink($ff);
                }
                @rmdir($dir);
            };

            // 占位侧：成品与源图都用内置 PNG
            if (!@copy($seed, $dir . '/' . $other . '.png') || !@copy($seed, $dir . '/' . $other . '-src.png')) {
                $cleanup();
                fail('保存失败，请检查 uploads 目录权限');
            }
            @chmod($dir . '/' . $other . '.png', 0644);
            @chmod($dir . '/' . $other . '-src.png', 0644);

            // 上传侧：成品
            if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $type . '.png')) {
                $cleanup();
                fail('保存失败，请检查 uploads 目录权限');
            }
            @chmod($dir . '/' . $type . '.png', 0644);

            // 上传侧：源图（优先用上传的原始图，否则用成品 PNG 兼作源图）
            $srcName = '';
            if ($srcInfo && @move_uploaded_file($srcInfo['tmp'], $dir . '/' . $type . '-src.' . $srcInfo['ext'])) {
                $srcName = $type . '-src.' . $srcInfo['ext'];
            }
            if ($srcName === '') {
                $srcName = $type . '-src.png';
                if (!@copy($dir . '/' . $type . '.png', $dir . '/' . $srcName)) {
                    $cleanup();
                    fail('原始图片保存失败，请检查 uploads 目录权限');
                }
            }
            @chmod($dir . '/' . $srcName, 0644);

            $srcs = [
                'default' => $type === 'default' ? $dirRel . '/' . $srcName : $dirRel . '/default-src.png',
                'pointer' => $type === 'pointer' ? $dirRel . '/' . $srcName : $dirRel . '/pointer-src.png',
            ];
            $baseName = trim((string) inp('name', ''));
            if ($baseName === '' && $srcInfo) $baseName = (string) ($_FILES['src']['name'] ?? '');
            if ($baseName === '') $baseName = '我的指针';

            $res = Appearance::addCursorEntry([
                'id'         => $id,
                'name'       => Appearance::nextCursorName($baseName, $lib),
                'createdAt'  => date('Y-m-d H:i:s'),
                'defaultSrc' => $srcs['default'],
                'pointerSrc' => $srcs['pointer'],
            ]);
            audit_log('appearance.cursor', '', '新增自定义指针「' . $res['entry']['name'] . '」');
            json_out([
                'ok'      => true,
                'id'      => $id,
                'created' => true,
                'entry'   => $res['entry'],
                'customs' => $res['customs'],
                'path'    => Appearance::customFinalRel($res['entry'], $type) . '?t=' . time(),
                'src'     => $srcs[$type],
            ]);
        }

        // 更新已有条目的一侧：成品覆盖，源图有上传则替换
        $dirRel = Appearance::CUSTOMS_DIR . '/' . $entry['id'];
        $dir = ROOT . '/' . $dirRel;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) fail('保存失败，请检查 uploads 目录权限');
        if (!@move_uploaded_file($f['tmp_name'], $dir . '/' . $type . '.png')) fail('保存失败，请检查 uploads 目录权限');
        @chmod($dir . '/' . $type . '.png', 0644);

        $srcRel = $type === 'default' ? $entry['defaultSrc'] : $entry['pointerSrc'];
        if ($srcInfo) {
            $newName = $type . '-src.' . $srcInfo['ext'];
            foreach (['png', 'jpg', 'jpeg', 'webp'] as $oldExt) {
                $old = $dir . '/' . $type . '-src.' . $oldExt;
                if (is_file($old) && $old !== $dir . '/' . $newName) @unlink($old);
            }
            if (!@move_uploaded_file($srcInfo['tmp'], $dir . '/' . $newName)) fail('原始图片保存失败，请检查 uploads 目录权限');
            @chmod($dir . '/' . $newName, 0644);
            $srcRel = $dirRel . '/' . $newName;
        }
        $res = Appearance::updateCursorEntrySource($entry['id'], $type, $srcRel);
        audit_log('appearance.cursor', '', '更新自定义指针「' . $res['entry']['name'] . '」的' . ($type === 'default' ? '箭头' : '手型'));
        json_out([
            'ok'      => true,
            'id'      => $entry['id'],
            'created' => false,
            'entry'   => $res['entry'],
            'customs' => $res['customs'],
            'path'    => Appearance::customFinalRel($res['entry'], $type) . '?t=' . time(),
            'src'     => $srcRel,
        ]);
    }

    /** 从 ZIP 压缩包导入指针：按文件名识别箭头/手型，解压保存为源图并加入指针库（成品由前端按当前尺寸缩放后调 uploadCursor） */
    public static function uploadZipCursor(array $p): void
    {
        require_admin();

        if (!class_exists('ZipArchive')) fail('服务器未启用 ZipArchive 扩展，暂不支持压缩包导入，请改用单图上传');
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) fail('请选择要上传的 ZIP 压缩包');
        $f = $_FILES['file'];
        if (($f['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) fail('上传失败（错误码 ' . ($f['error'] ?? '?') . '）');
        if ((int) ($f['size'] ?? 0) > 5 * 1024 * 1024) fail('压缩包不要超过 5MB');
        $name = (string) ($f['name'] ?? '');
        if (strtolower((string) pathinfo($name, PATHINFO_EXTENSION)) !== 'zip') fail('请上传 .zip 压缩包');
        $tmp = (string) ($f['tmp_name'] ?? '');
        if ($tmp === '' || !is_file($tmp)) fail('上传文件无效');

        $zip = new ZipArchive();
        if ($zip->open($tmp) !== true) fail('无法打开 ZIP，请确认压缩包没有损坏或加密');
        if ($zip->numFiles > 200) {
            $zip->close();
            fail('压缩包内文件过多（最多 200 项）');
        }

        $found = ['default' => [], 'pointer' => []];
        $totalBytes = 0;
        $tooBig = false;
        try {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $stat = $zip->statIndex($i);
                if (!$stat || empty($stat['name'])) continue;
                $entryName = str_replace('\\', '/', (string) $stat['name']);
                if (str_ends_with($entryName, '/')) continue;                       // 目录
                $base = basename($entryName);
                if ($base === '' || $base[0] === '.' || str_starts_with($base, '._')) continue; // 隐藏文件 / macOS 资源叉
                if (str_contains($entryName, '__MACOSX/')) continue;
                $ext = strtolower((string) pathinfo($base, PATHINFO_EXTENSION));
                if (!in_array($ext, ['png', 'jpg', 'jpeg', 'webp'], true)) continue;            // 说明.txt 等忽略
                $size = (int) ($stat['size'] ?? 0);
                if ($size <= 0 || $size > 2 * 1024 * 1024) continue;            // 单张超过 2MB 忽略
                $totalBytes += $size;
                if ($totalBytes > 10 * 1024 * 1024) { $tooBig = true; break; }

                $type = self::detectCursorType($base);
                if ($type === '') continue;
                $bytes = $zip->getFromIndex($i);
                if ($bytes === false) continue;
                $info = @getimagesizefromstring($bytes);
                $map = [IMAGETYPE_PNG => 'png', IMAGETYPE_JPEG => 'jpg', IMAGETYPE_WEBP => 'webp'];
                if (!$info || !isset($map[$info[2] ?? 0])) continue;
                $w = (int) $info[0];
                $h = (int) $info[1];
                if ($w < 16 || $h < 16 || $w > 1024 || $h > 1024) continue;
                $found[$type][] = [
                    'name'  => $entryName,
                    'base'  => $base,
                    'bytes' => $bytes,
                    'ext'   => $map[$info[2]],
                    'w'     => $w,
                    'h'     => $h,
                ];
            }
        } finally {
            $zip->close();
        }
        if ($tooBig) fail('压缩包内图片总大小超过 10MB，请压缩后再上传');

        $labels = ['default' => '箭头', 'pointer' => '手型'];
        $hints  = [
            'default' => 'default / arrow / normal / cursor / 箭头 / 默认',
            'pointer' => 'pointer / hand / link / click / 手型 / 点击',
        ];
        foreach ($labels as $t => $label) {
            $n = count($found[$t]);
            if ($n === 0) {
                fail('压缩包里没有识别到「' . $label . '」图片：文件名需包含 ' . $hints[$t] . ' 关键词（示例：my-' . $t . '.png）');
            }
            if ($n > 1) {
                $names = array_map(static fn(array $x): string => $x['base'], array_slice($found[$t], 0, 4));
                fail('压缩包里有 ' . $n . ' 张图片被识别为「' . $label . '」：' . implode('、', $names) . '，请只保留一张');
            }
        }

        // 写入指针库：uploads/appearance/customs/<id>/{type}-src.<ext>
        $cfgNow = Appearance::get();
        $libNow = Appearance::sanitizeCustoms($cfgNow['cursor']['customs'] ?? []);
        $id = Appearance::genCustomId($libNow);
        $dirRel = Appearance::CUSTOMS_DIR . '/' . $id;
        $dir = ROOT . '/' . $dirRel;
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) fail('保存失败，请检查 uploads 目录权限');
        $out = [];
        foreach (['default', 'pointer'] as $t) {
            $item = $found[$t][0];
            $srcName = $t . '-src.' . $item['ext'];
            if (@file_put_contents($dir . '/' . $srcName, $item['bytes']) === false) {
                foreach (glob($dir . '/*') ?: [] as $ff) {
                    if (is_file($ff)) @unlink($ff);
                }
                @rmdir($dir);
                fail('保存失败，请检查 uploads 目录权限');
            }
            @chmod($dir . '/' . $srcName, 0644);
            $out[$t] = [
                'src'  => $dirRel . '/' . $srcName,
                'name' => $item['base'],
                'w'    => $item['w'],
                'h'    => $item['h'],
            ];
        }

        $nameIn = trim((string) inp('name', ''));
        if ($nameIn === '') $nameIn = (string) pathinfo($name, PATHINFO_FILENAME);
        $libName = Appearance::nextCursorName($nameIn, $libNow);
        $res = Appearance::addCursorEntry([
            'id'         => $id,
            'name'       => $libName,
            'createdAt'  => date('Y-m-d H:i:s'),
            'defaultSrc' => $out['default']['src'],
            'pointerSrc' => $out['pointer']['src'],
        ]);
        audit_log('appearance.cursor', '', '压缩包导入指针「' . $libName . '」：' . $out['default']['name'] . ' / ' . $out['pointer']['name']);
        json_out([
            'ok'      => true,
            'sources' => $out,
            'entry'   => $res['entry'],
            'customs' => $res['customs'],
        ]);
    }

    /** 重命名指针库条目 */
    public static function renameCursor(array $p): void
    {
        require_admin();
        $id = trim((string) inp('id', ''));
        $name = (string) inp('name', '');
        if ($id === '') fail('缺少指针条目 id');
        try {
            $res = Appearance::renameCursorEntry($id, $name);
        } catch (InvalidArgumentException $e) {
            fail($e->getMessage());
        }
        audit_log('appearance.cursor', '', '重命名指针为「' . $res['entry']['name'] . '」');
        json_out(['ok' => true, 'entry' => $res['entry'], 'customs' => $res['customs']]);
    }

    /** 删除指针库条目（含磁盘文件） */
    public static function deleteCursor(array $p): void
    {
        require_admin();
        $id = trim((string) inp('id', ''));
        if ($id === '') fail('缺少指针条目 id');
        try {
            $res = Appearance::removeCursorEntry($id);
        } catch (InvalidArgumentException $e) {
            fail($e->getMessage());
        }
        audit_log('appearance.cursor', '', '删除自定义指针「' . $res['removed'] . '」');
        json_out([
            'ok'         => true,
            'removed'    => $res['removed'],
            'customs'    => $res['customs'],
            'selectedId' => $res['selectedId'],
            'style'      => $res['style'],
        ]);
    }

    /** 按文件名关键词判断指针类型：pointer 类优先，其次 default 类；无法判断返回空串 */
    private static function detectCursorType(string $filename): string
    {
        $stem = strtolower((string) pathinfo($filename, PATHINFO_FILENAME));
        if (preg_match('/(?<![a-z])(pointer|hand|link|click)(?![a-z])/', $stem) || str_contains($stem, '手型') || str_contains($stem, '点击')) {
            return 'pointer';
        }
        if (preg_match('/(?<![a-z])(default|arrow|normal|cursor)(?![a-z])/', $stem) || str_contains($stem, '箭头') || str_contains($stem, '默认')) {
            return 'default';
        }
        return '';
    }
}
