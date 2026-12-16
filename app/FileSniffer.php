<?php
/**
 * 资源文件嗅探：按文件头尾结构 / 魔数 / 内嵌特征判断真实类型，扩展名仅作参考。
 * 后台审核专用：只读探测，不修改资源状态、不拦截下载。
 *
 * 深度策略：小文件全量读取；大文件读前 8MB + 后 1MB，并在结果里标注未全量扫描。
 * 远端文件（R2 私有桶）通过预签名 URL + HTTP Range 分段读取，不整文件下载。
 */
class FileSniffer
{
    private const HEAD_LIMIT = 8388608; // 8MB
    private const TAIL_LIMIT = 1048576; // 1MB
    private const CACHE_TTL  = 86400;   // 探测结果缓存 1 天

    private const TYPES = [
        'png'        => ['label' => 'PNG 图片', 'mime' => 'image/png', 'cat' => 'image'],
        'jpeg'       => ['label' => 'JPEG 图片', 'mime' => 'image/jpeg', 'cat' => 'image'],
        'gif'        => ['label' => 'GIF 图片', 'mime' => 'image/gif', 'cat' => 'image'],
        'webp'       => ['label' => 'WebP 图片', 'mime' => 'image/webp', 'cat' => 'image'],
        'bmp'        => ['label' => 'BMP 图片', 'mime' => 'image/bmp', 'cat' => 'image'],
        'ico'        => ['label' => 'ICO 图标', 'mime' => 'image/x-icon', 'cat' => 'image'],
        'tiff'       => ['label' => 'TIFF 图片', 'mime' => 'image/tiff', 'cat' => 'image'],
        'psd'        => ['label' => 'Photoshop PSD', 'mime' => 'image/vnd.adobe.photoshop', 'cat' => 'image'],
        'avif'       => ['label' => 'AVIF 图片', 'mime' => 'image/avif', 'cat' => 'image'],
        'heic'       => ['label' => 'HEIC 图片', 'mime' => 'image/heic', 'cat' => 'image'],
        'svg'        => ['label' => 'SVG 矢量图', 'mime' => 'image/svg+xml', 'cat' => 'image'],
        'pdf'        => ['label' => 'PDF 文档', 'mime' => 'application/pdf', 'cat' => 'document'],
        'ole'        => ['label' => 'OLE 复合文档（DOC/XLS/PPT）', 'mime' => 'application/x-ole-storage', 'cat' => 'document'],
        'zip'        => ['label' => 'ZIP 压缩包', 'mime' => 'application/zip', 'cat' => 'archive'],
        'zip_apk'    => ['label' => 'Android APK 安装包', 'mime' => 'application/vnd.android.package-archive', 'cat' => 'archive'],
        'zip_jar'    => ['label' => 'Java JAR 包', 'mime' => 'application/java-archive', 'cat' => 'archive'],
        'zip_docx'   => ['label' => 'Word 文档（OOXML）', 'mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'cat' => 'document'],
        'zip_xlsx'   => ['label' => 'Excel 表格（OOXML）', 'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'cat' => 'document'],
        'zip_pptx'   => ['label' => 'PowerPoint 演示（OOXML）', 'mime' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'cat' => 'document'],
        'zip_epub'   => ['label' => 'EPUB 电子书', 'mime' => 'application/epub+zip', 'cat' => 'document'],
        'rar'        => ['label' => 'RAR 压缩包', 'mime' => 'application/vnd.rar', 'cat' => 'archive'],
        '7z'         => ['label' => '7-Zip 压缩包', 'mime' => 'application/x-7z-compressed', 'cat' => 'archive'],
        'gzip'       => ['label' => 'GZIP 压缩数据', 'mime' => 'application/gzip', 'cat' => 'archive'],
        'bzip2'      => ['label' => 'BZIP2 压缩数据', 'mime' => 'application/x-bzip2', 'cat' => 'archive'],
        'xz'         => ['label' => 'XZ 压缩数据', 'mime' => 'application/x-xz', 'cat' => 'archive'],
        'tar'        => ['label' => 'TAR 归档', 'mime' => 'application/x-tar', 'cat' => 'archive'],
        'exe'        => ['label' => 'Windows PE 可执行文件', 'mime' => 'application/vnd.microsoft.portable-executable', 'cat' => 'executable'],
        'elf'        => ['label' => 'Linux ELF 可执行文件', 'mime' => 'application/x-executable', 'cat' => 'executable'],
        'macho'      => ['label' => 'macOS Mach-O 可执行文件', 'mime' => 'application/x-mach-binary', 'cat' => 'executable'],
        'dex'        => ['label' => 'Android DEX 字节码', 'mime' => 'application/x-dex', 'cat' => 'executable'],
        'java_class' => ['label' => 'Java Class 字节码', 'mime' => 'application/java-vm', 'cat' => 'executable'],
        'swf'        => ['label' => 'Flash SWF', 'mime' => 'application/x-shockwave-flash', 'cat' => 'executable'],
        'wasm'       => ['label' => 'WebAssembly 模块', 'mime' => 'application/wasm', 'cat' => 'executable'],
        'mp4'        => ['label' => 'MP4 视频', 'mime' => 'video/mp4', 'cat' => 'media'],
        'mov'        => ['label' => 'QuickTime MOV 视频', 'mime' => 'video/quicktime', 'cat' => 'media'],
        'mkv'        => ['label' => 'Matroska MKV 视频', 'mime' => 'video/x-matroska', 'cat' => 'media'],
        'webm'       => ['label' => 'WebM 视频', 'mime' => 'video/webm', 'cat' => 'media'],
        'avi'        => ['label' => 'AVI 视频', 'mime' => 'video/x-msvideo', 'cat' => 'media'],
        'wav'        => ['label' => 'WAV 音频', 'mime' => 'audio/wav', 'cat' => 'media'],
        'mp3'        => ['label' => 'MP3 音频', 'mime' => 'audio/mpeg', 'cat' => 'media'],
        'flac'       => ['label' => 'FLAC 无损音频', 'mime' => 'audio/flac', 'cat' => 'media'],
        'ogg'        => ['label' => 'OGG 音视频', 'mime' => 'audio/ogg', 'cat' => 'media'],
        'html'       => ['label' => 'HTML 网页', 'mime' => 'text/html', 'cat' => 'text'],
        'php'        => ['label' => 'PHP 脚本', 'mime' => 'application/x-httpd-php', 'cat' => 'executable'],
        'script'     => ['label' => '脚本文件', 'mime' => 'text/plain', 'cat' => 'text'],
        'text'       => ['label' => '纯文本', 'mime' => 'text/plain', 'cat' => 'text'],
    ];

    private const CAT_LABELS = [
        'image'      => '图片',
        'document'   => '文档',
        'archive'    => '压缩包 / 容器',
        'executable' => '可执行 / 脚本',
        'media'      => '音视频',
        'text'       => '文本',
        'other'      => '其他',
    ];

    /** 各真实类型对应的合理扩展名 */
    private const TYPE_EXTS = [
        'png'        => ['png'],
        'jpeg'       => ['jpg', 'jpeg', 'jpe', 'jfif'],
        'gif'        => ['gif'],
        'webp'       => ['webp'],
        'bmp'        => ['bmp'],
        'ico'        => ['ico'],
        'tiff'       => ['tif', 'tiff'],
        'psd'        => ['psd'],
        'avif'       => ['avif'],
        'heic'       => ['heic', 'heif'],
        'svg'        => ['svg'],
        'pdf'        => ['pdf'],
        'ole'        => ['doc', 'xls', 'ppt', 'msi', 'msg'],
        'zip'        => ['zip'],
        'zip_apk'    => ['apk', 'xapk', 'apks'],
        'zip_jar'    => ['jar'],
        'zip_docx'   => ['docx', 'docm', 'dotx'],
        'zip_xlsx'   => ['xlsx', 'xlsm', 'xltx'],
        'zip_pptx'   => ['pptx', 'pptm', 'potx'],
        'zip_epub'   => ['epub'],
        'rar'        => ['rar'],
        '7z'         => ['7z'],
        'gzip'       => ['gz', 'gzip', 'tgz'],
        'bzip2'      => ['bz2', 'tbz2'],
        'xz'         => ['xz', 'txz'],
        'tar'        => ['tar'],
        'exe'        => ['exe', 'dll', 'sys', 'scr', 'com', 'asi', 'cleo', 'cs', 'ocx', 'cpl'],
        'elf'        => ['elf', 'so', 'bin', 'out', 'o'],
        'macho'      => ['macho', 'dylib', 'dmg', 'app'],
        'dex'        => ['dex'],
        'java_class' => ['class'],
        'swf'        => ['swf'],
        'wasm'       => ['wasm'],
        'mp4'        => ['mp4', 'm4v'],
        'mov'        => ['mov', 'qt'],
        'mkv'        => ['mkv'],
        'webm'       => ['webm'],
        'avi'        => ['avi'],
        'wav'        => ['wav'],
        'mp3'        => ['mp3'],
        'flac'       => ['flac'],
        'ogg'        => ['ogg', 'oga', 'opus'],
        'html'       => ['html', 'htm', 'xhtml', 'shtml'],
        'php'        => ['php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'php8', 'phar'],
        'script'     => ['sh', 'bash', 'bat', 'cmd', 'ps1', 'vbs', 'js', 'mjs', 'py', 'rb', 'pl', 'lua', 'cs'],
        'text'       => ['txt', 'md', 'markdown', 'json', 'xml', 'csv', 'tsv', 'log', 'ini', 'cfg', 'conf', 'yml', 'yaml',
                         'sql', 'reg', 'inf', 'nfo', 'srt', 'vtt', 'css', 'less', 'scss', 'c', 'h', 'cpp', 'hpp', 'java',
                         'go', 'rs', 'ts', 'tsx', 'jsx', 'vue', 'dat'],
    ];

    private const ARCHIVE_TYPES = ['zip', 'zip_apk', 'zip_jar', 'zip_docx', 'zip_xlsx', 'zip_pptx', 'zip_epub', 'rar', '7z', 'gzip', 'bzip2', 'xz', 'tar'];
    private const EXE_TYPES = ['exe', 'elf', 'macho', 'dex', 'java_class', 'swf', 'wasm'];
    private const SCRIPT_TEXT_TYPES = ['html', 'php', 'svg', 'script'];

    private const PE_MACHINES = [0x014c, 0x8664, 0x01c0, 0x01c4, 0xaa64, 0x0200, 0x5064, 0x01f0, 0x01f2];

    /**
     * 对一条资源记录做嗅探（带 1 天文件缓存）。
     *
     * @param array $r resources 表记录（至少含 id/file_path/file_name/file_type/file_size）
     * @return array{ok:bool,error?:string,declaredExt?:string,declaredLabel?:string,detected?:string,
     *               detectedLabel?:string,mime?:string,category?:string,categoryLabel?:string,match?:bool|null,
     *               risk?:string,flags?:array,scan?:array}
     */
    public static function sniffResource(array $r): array
    {
        $id = (int) ($r['id'] ?? 0);
        $path = (string) ($r['file_path'] ?? '');
        if ($path === '') return ['ok' => false, 'error' => '该资源没有上传文件'];

        $cacheFile = self::cacheFile($id, $path, (string) ($r['file_size'] ?? ''));
        if ($cacheFile && is_file($cacheFile) && time() - (int) filemtime($cacheFile) < self::CACHE_TTL) {
            $cached = json_decode((string) @file_get_contents($cacheFile), true);
            if (is_array($cached) && !empty($cached['ok'])) return $cached;
        }

        try {
            [$head, $tail, $tailAbs, $full, $size] = self::readSample($path, (int) ($r['file_size'] ?? 0));
            $result = self::analyze($r, $head, $tail, $tailAbs, $full, $size);
        } catch (Throwable $e) {
            return ['ok' => false, 'error' => $e->getMessage()];
        }

        if ($cacheFile) {
            $dir = dirname($cacheFile);
            if (is_dir($dir) || @mkdir($dir, 0775, true)) {
                @file_put_contents($cacheFile, json_encode($result, JSON_UNESCAPED_UNICODE), LOCK_EX);
            }
        }
        return $result;
    }

    private static function cacheFile(int $id, string $path, string $size): string
    {
        $dir = ROOT . '/storage/cache';
        return $dir . '/probe_' . md5($id . '|' . $path . '|' . $size) . '.json';
    }

    /**
     * 读取文件样本：返回 [head, tail, tailAbs, full, size]
     * @return array{0:string,1:string,2:int,3:bool,4:int}
     */
    private static function readSample(string $path, int $sizeHint): array
    {
        if (Storage::isRemote() && Storage::isRemoteKey($path)) {
            return self::readRemoteSample($path, $sizeHint);
        }

        $base = realpath(ROOT . '/uploads');
        $abs = realpath(ROOT . '/uploads/' . $path);
        if (!$abs || !$base || strpos($abs, $base) !== 0 || !is_file($abs)) {
            throw new RuntimeException('文件不存在或已丢失');
        }
        $size = (int) filesize($abs);
        if ($size <= 0) throw new RuntimeException('文件为空');
        $fh = @fopen($abs, 'rb');
        if (!$fh) throw new RuntimeException('服务器无法读取该文件');

        if ($size <= self::HEAD_LIMIT) {
            $head = (string) stream_get_contents($fh, self::HEAD_LIMIT);
            fclose($fh);
            return [$head, '', $size, true, $size];
        }
        $head = (string) stream_get_contents($fh, self::HEAD_LIMIT);
        $tailAbs = max(0, $size - self::TAIL_LIMIT);
        try { fseek($fh, $tailAbs); } catch (Throwable $e) {}
        $tail = (string) stream_get_contents($fh, self::TAIL_LIMIT);
        fclose($fh);
        if ($head === '') throw new RuntimeException('读取文件失败');
        return [$head, $tail, $tailAbs, false, $size];
    }

    /** @return array{0:string,1:string,2:int,3:bool,4:int} */
    private static function readRemoteSample(string $path, int $sizeHint): array
    {
        if (!function_exists('curl_init')) throw new RuntimeException('服务器缺少 curl 扩展，无法读取对象存储文件');
        $url = Storage::presignGet($path, 600);

        // 1) 文件头
        [$code, $head, $headers] = self::httpRange($url, '0-' . (self::HEAD_LIMIT - 1), self::HEAD_LIMIT);
        if ($head === '' || ($code !== 200 && $code !== 206)) {
            throw new RuntimeException('无法从对象存储读取文件（HTTP ' . $code . '）');
        }
        $total = 0;
        $cr = self::parseContentRange($headers['content-range'] ?? '');
        if ($cr) $total = $cr['total'];
        elseif (!empty($headers['content-length'])) $total = (int) $headers['content-length'];
        if ($total <= 0) $total = max($sizeHint, strlen($head));

        if (strlen($head) >= $total) {
            return [$head, '', $total, true, $total];
        }

        // 2) 文件尾（Range 不支持时降级为只扫头部）
        [$tcode, $tail, $theaders] = self::httpRange($url, '-' . self::TAIL_LIMIT, self::TAIL_LIMIT);
        $tailAbs = $total;
        if ($tcode === 206 && $tail !== '') {
            $tcr = self::parseContentRange($theaders['content-range'] ?? '');
            $tailAbs = $tcr ? $tcr['start'] : max(0, $total - strlen($tail));
            if ($tcr && $tcr['total'] > 0) $total = $tcr['total'];
        } else {
            $tail = '';
        }
        return [$head, $tail, $tailAbs, false, $total];
    }

    /**
     * 带上限的 HTTP Range 读取（R2/S3 预签名 URL）。
     * @return array{0:int,1:string,2:array<string,string>} [httpCode, body, headers]
     */
    private static function httpRange(string $url, string $range, int $maxBytes): array
    {
        $buf = '';
        $headers = [];
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => false,
            CURLOPT_HEADER         => false,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS      => 3,
            CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_TIMEOUT        => 25,
            CURLOPT_RANGE          => $range,
            CURLOPT_USERAGENT      => 'GTAmodchs-FileSniffer/1.0',
            CURLOPT_HEADERFUNCTION => static function ($ch, $line) use (&$headers) {
                $p = strpos($line, ':');
                if ($p !== false) {
                    $k = strtolower(trim(substr($line, 0, $p)));
                    $v = trim(substr($line, $p + 1));
                    if ($k !== '') $headers[$k] = $v;
                }
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION  => static function ($ch, $data) use (&$buf, $maxBytes) {
                $remain = $maxBytes - strlen($buf);
                if ($remain <= 0) return 0; // 超出上限，中止传输
                if (strlen($data) > $remain) {
                    $buf .= substr($data, 0, $remain);
                    return 0;
                }
                $buf .= $data;
                return strlen($data);
            },
        ]);
        curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($code === 0 && $err !== '' && $buf === '') {
            throw new RuntimeException('读取对象存储失败：' . $err);
        }
        return [$code, $buf, $headers];
    }

    /** @return array{start:int,end:int,total:int}|null */
    private static function parseContentRange(string $v): ?array
    {
        if (preg_match('/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i', $v, $m)) {
            return ['start' => (int) $m[1], 'end' => (int) $m[2], 'total' => $m[3] === '*' ? 0 : (int) $m[3]];
        }
        if (preg_match('/bytes\s+\*\/(\d+)/i', $v, $m)) {
            return ['start' => 0, 'end' => 0, 'total' => (int) $m[1]];
        }
        return null;
    }

    private static function analyze(array $r, string $head, string $tail, int $tailAbs, bool $full, int $size): array
    {
        $headLen = strlen($head);
        $flags = [];

        $declaredExt = strtolower((string) pathinfo((string) ($r['file_name'] ?? ''), PATHINFO_EXTENSION));
        if ($declaredExt === '') {
            $declaredExt = strtolower(trim((string) ($r['file_type'] ?? ''), ". \t\n\r\0\x0B"));
        }

        $detected = self::detectType($head, $tail);
        $meta = self::TYPES[$detected] ?? ['label' => '未知 / 未识别类型', 'mime' => 'application/octet-stream', 'cat' => 'other'];

        // 扩展名一致性
        $match = self::matchExt($declaredExt, $detected);
        if ($match === false) {
            $declaredText = $declaredExt !== '' ? '.' . $declaredExt : '无扩展名';
            if (in_array($detected, self::EXE_TYPES, true) || $detected === 'php') {
                self::flag($flags, 'danger', 'ext_mismatch', '扩展名与真实类型不符：声明为 ' . $declaredText . '，实际为「' . $meta['label'] . '」');
            } elseif (in_array($detected, self::SCRIPT_TEXT_TYPES, true)) {
                $level = self::isBinaryLikeExt($declaredExt) ? 'danger' : 'warn';
                self::flag($flags, $level, 'ext_mismatch', '扩展名与真实类型不符：声明为 ' . $declaredText . '，实际为「' . $meta['label'] . '」');
            } else {
                self::flag($flags, 'warn', 'ext_mismatch', '扩展名与真实类型不符：声明为 ' . $declaredText . '，实际为「' . $meta['label'] . '」');
            }
        } elseif ($match === null && $declaredExt !== '') {
            self::flag($flags, 'info', 'ext_unknown', '无法通过特征确认扩展名 .' . $declaredExt . ' 是否与内容一致');
        }

        if (in_array($detected, self::EXE_TYPES, true)) {
            self::flag($flags, 'info', 'executable', '文件本身是可执行程序（' . $meta['label'] . '），请确认用途');
        }

        // 结构 / 内嵌特征分析
        self::analyzeStructure($detected, $head, $tail, $tailAbs, $full, $size, $flags);
        self::scanEmbedded($detected, $head, $tail, $tailAbs, $full, $flags);

        $risk = 'ok';
        foreach ($flags as $f) {
            if ($f['level'] === 'danger') { $risk = 'danger'; break; }
            if ($f['level'] === 'warn') $risk = 'warn';
        }

        $cat = $meta['cat'];
        return [
            'ok'             => true,
            'declaredExt'    => $declaredExt,
            'declaredLabel'  => $declaredExt !== '' ? strtoupper($declaredExt) : '无扩展名',
            'detected'       => $detected,
            'detectedLabel'  => $meta['label'],
            'mime'           => $meta['mime'],
            'category'       => $cat,
            'categoryLabel'  => self::CAT_LABELS[$cat] ?? '其他',
            'match'          => $match,
            'risk'           => $risk,
            'flags'          => $flags,
            'scan'           => [
                'full'       => $full,
                'size'       => $size,
                'headBytes'  => $headLen,
                'tailBytes'  => strlen($tail),
                'hasTail'    => $tail !== '',
                'note'       => $full
                    ? '已全量扫描（' . self::fmtBytes($size) . '）'
                    : '大文件仅扫描前 8MB + 后 1MB（未全量扫描，共 ' . self::fmtBytes($size) . '）',
            ],
        ];
    }

    private static function flag(array &$flags, string $level, string $code, string $message, string $evidence = ''): void
    {
        $key = $code . '|' . ($evidence !== '' ? $evidence : $message);
        foreach ($flags as $f) {
            $cur = ($f['code'] ?? '') . '|' . (($f['evidence'] ?? '') !== '' ? $f['evidence'] : ($f['message'] ?? ''));
            if ($cur === $key) return;
        }
        if (count($flags) >= 16) return;
        $item = ['level' => $level, 'code' => $code, 'message' => $message];
        if ($evidence !== '') $item['evidence'] = $evidence;
        $flags[] = $item;
    }

    private static function matchExt(string $ext, string $type): ?bool
    {
        if ($ext === '') return null;
        if ($type === 'unknown') return null;
        if ($type === 'text') {
            // 纯文本内容：文本/脚本类扩展名都算合理；只有明确的二进制类型扩展名才算不符
            $m = self::extTypeMap();
            if (!isset($m[$ext])) return true; // 游戏自定义扩展名（handling.cfg、map.ipl 等）
            $t = $m[$ext];
            return in_array($t, ['html', 'script', 'php', 'svg'], true) || (self::TYPES[$t]['cat'] ?? '') === 'text';
        }
        $exts = self::TYPE_EXTS[$type] ?? [];
        if (in_array($ext, $exts, true)) return true;
        return false;
    }

    /** 扩展名 → 类型（用于纯文本匹配判断） */
    private static function extTypeMap(): array
    {
        static $map = null;
        if ($map !== null) return $map;
        $map = [];
        foreach (self::TYPE_EXTS as $type => $exts) {
            if ($type === 'text') continue;
            foreach ($exts as $e) $map[$e] = $type;
        }
        return $map;
    }

    private static function isBinaryLikeExt(string $ext): bool
    {
        if ($ext === '') return false;
        $map = self::extTypeMap();
        if (!isset($map[$ext])) return false;
        $t = $map[$ext];
        $cat = self::TYPES[$t]['cat'] ?? 'other';
        return in_array($cat, ['image', 'archive', 'media', 'executable'], true) || $cat === 'document';
    }

    private static function detectType(string $head, string $tail): string
    {
        $n = strlen($head);
        if ($n === 0) return 'unknown';

        // 可执行 / 字节码
        if ($n >= 2 && substr($head, 0, 2) === 'MZ') {
            $isTextMz = self::looksLikeText($head);
            $off = $n >= 0x40 ? (int) unpack('V', substr($head, 0x3C, 4))[1] : 0;
            if ($off > 0 && $off + 4 <= $n && substr($head, $off, 4) === "PE\0\0") return 'exe';
            if (!$isTextMz) return 'exe'; // DOS MZ 或畸形 PE，按可执行待查
        }
        if (strncmp($head, "\x7FELF", 4) === 0) return 'elf';
        if (strncmp($head, "dex\n", 4) === 0) return 'dex';
        if ($n >= 4) {
            $magic = bin2hex(substr($head, 0, 4));
            if (in_array($magic, ['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe'], true)) return 'macho';
            if ($magic === 'cafebabe') {
                $v = $n >= 8 ? unpack('N', substr($head, 4, 4))[1] : 0;
                if ($v > 0 && $v <= 20) return 'macho'; // fat Mach-O，架构数
                return 'java_class';
            }
        }
        if (strncmp($head, 'FWS', 3) === 0 || strncmp($head, 'CWS', 3) === 0 || strncmp($head, 'ZWS', 3) === 0) return 'swf';
        if (strncmp($head, "\x00asm", 4) === 0) return 'wasm';

        // 图片
        if (strncmp($head, "\x89PNG\r\n\x1A\n", 8) === 0) return 'png';
        if (strncmp($head, "\xFF\xD8\xFF", 3) === 0) return 'jpeg';
        if (strncmp($head, 'GIF87a', 6) === 0 || strncmp($head, 'GIF89a', 6) === 0) return 'gif';
        if (strncmp($head, 'BM', 2) === 0 && $n >= 18) return 'bmp';
        if (strncmp($head, "\x00\x00\x01\x00", 4) === 0) return 'ico';
        if (strncmp($head, 'II*\0', 4) === 0 || strncmp($head, 'MM\0*', 4) === 0) return 'tiff';
        if (strncmp($head, '8BPS', 4) === 0) return 'psd';
        if ($n >= 12 && substr($head, 0, 4) === 'RIFF') {
            $riff = substr($head, 8, 4);
            if ($riff === 'WEBP') return 'webp';
            if ($riff === 'WAVE') return 'wav';
            if ($riff === 'AVI ') return 'avi';
        }
        if ($n >= 12 && substr($head, 4, 4) === 'ftyp') {
            $brand = strtolower(substr($head, 8, 4));
            if (in_array($brand, ['avif', 'avis'], true)) return 'avif';
            if (in_array($brand, ['heic', 'heix', 'hevc', 'mif1', 'msf1'], true)) return 'heic';
            if ($brand === 'qt  ') return 'mov';
            return 'mp4';
        }

        // 文档 / 压缩 / 容器
        if (strncmp($head, '%PDF-', 5) === 0) return 'pdf';
        if (strncmp($head, "\xD0\xCF\x11\xE0\xA1\xB1\x1A\xE1", 8) === 0) return 'ole';
        if (strncmp($head, "PK\x03\x04", 4) === 0 || strncmp($head, "PK\x05\x06", 4) === 0 || strncmp($head, "PK\x07\x08", 4) === 0) {
            $probe = $head . "\n" . $tail;
            if (strpos($probe, 'AndroidManifest.xml') !== false && (strpos($probe, 'classes.dex') !== false || strpos($probe, 'resources.arsc') !== false)) return 'zip_apk';
            if (strpos($probe, 'word/') !== false && (strpos($probe, '[Content_Types].xml') !== false || strpos($probe, 'docProps/') !== false)) return 'zip_docx';
            if (strpos($probe, 'xl/') !== false && (strpos($probe, '[Content_Types].xml') !== false || strpos($probe, 'docProps/') !== false)) return 'zip_xlsx';
            if (strpos($probe, 'ppt/') !== false && (strpos($probe, '[Content_Types].xml') !== false || strpos($probe, 'docProps/') !== false)) return 'zip_pptx';
            if (strpos($probe, 'META-INF/MANIFEST.MF') !== false) return 'zip_jar';
            if (strpos($probe, 'META-INF/container.xml') !== false) return 'zip_epub';
            return 'zip';
        }
        if (strncmp($head, "Rar!\x1A\x07", 6) === 0) return 'rar';
        if (strncmp($head, "7z\xBC\xAF\x27\x1C", 6) === 0) return '7z';
        if (strncmp($head, "\x1F\x8B", 2) === 0) return 'gzip';
        if (strncmp($head, 'BZh', 3) === 0) return 'bzip2';
        if (strncmp($head, "\xFD7zXZ\x00", 6) === 0) return 'xz';
        if ($n >= 262 && substr($head, 257, 5) === 'ustar') return 'tar';

        // 音视频
        if (strncmp($head, "\x1A\x45\xDF\xA3", 4) === 0) {
            return stripos(substr($head, 0, 64), 'webm') !== false ? 'webm' : 'mkv';
        }
        if (strncmp($head, 'fLaC', 4) === 0) return 'flac';
        if (strncmp($head, 'OggS', 4) === 0) return 'ogg';
        if (strncmp($head, 'ID3', 3) === 0) return 'mp3';
        if ($n >= 2 && ord($head[0]) === 0xFF && in_array(ord($head[1]) & 0xFE, [0xFA, 0xF2, 0xEA, 0xE2], true)) return 'mp3';

        // 文本类
        $txt = self::looksLikeText($head);
        if ($txt) {
            $sample = ltrim(preg_replace('/^\xEF\xBB\xBF/', '', substr($head, 0, 4096)) ?? '');
            $lower = strtolower($sample);
            if (strpos($lower, '<?php') !== false && strpos($lower, '<?php') < 512) return 'php';
            $startsHtml = str_starts_with($lower, '<!doctype html') || str_starts_with($lower, '<html') || str_starts_with($lower, '<head') || str_starts_with($lower, '<body');
            if ($startsHtml) return 'html';
            if (strpos($lower, '<svg') !== false && strpos($lower, '<svg') < 2048 && !str_starts_with($lower, '<html')) return 'svg';
            if (str_starts_with($sample, '#!')) return 'script';
            if (str_starts_with($lower, '<?xml') && strpos($lower, '<svg') !== false) return 'svg';
            return 'text';
        }
        return 'unknown';
    }

    private static function looksLikeText(string $buf): bool
    {
        $sample = substr($buf, 0, 4096);
        if ($sample === '') return false;
        if (strlen($buf) > 4096) {
            // 截断可能落在多字节 UTF-8 字符中间，逐步去掉末尾字节再校验
            for ($i = 0; $i < 4 && $sample !== '' && !mb_check_encoding($sample, 'UTF-8'); $i++) {
                $sample = substr($sample, 0, -1);
            }
        }
        if ($sample === '') return false;
        if (strpos($sample, "\0") !== false) return false;
        $ctrl = preg_match_all('/[\x01-\x08\x0B\x0C\x0E-\x1F]/', $sample);
        if ($ctrl > 2) return false;
        return mb_check_encoding($sample, 'UTF-8');
    }

    private static function analyzeStructure(string $type, string $head, string $tail, int $tailAbs, bool $full, int $size, array &$flags): void
    {
        if ($type === 'png') {
            $pos = 8;
            $n = strlen($head);
            $iendEnd = null;
            $chunks = 0;
            $bad = false;
            $hasIhdr = false;
            while ($pos + 12 <= $n && $chunks < 5000) {
                $lenArr = unpack('N', substr($head, $pos, 4));
                $len = (int) ($lenArr[1] ?? 0);
                $ctype = substr($head, $pos + 4, 4);
                if (!preg_match('/^[A-Za-z]{4}$/', $ctype)) { $bad = true; break; }
                if ($ctype === 'IHDR') $hasIhdr = true;
                $next = $pos + 12 + $len;
                if ($next > $n) break;
                $chunks++;
                if ($ctype === 'IEND') { $iendEnd = $next; break; }
                $pos = $next;
            }
            if ($iendEnd === null && $tail !== '') {
                $tp = strpos($tail, 'IEND');
                if ($tp !== false) $iendEnd = $tailAbs + $tp + 8;
            }
            if (!$hasIhdr && $iendEnd === null && $bad) {
                self::flag($flags, 'warn', 'png_structure', 'PNG 块结构异常（无法解析有效的 IHDR / 数据块）');
            } elseif ($iendEnd === null && !$full) {
                self::flag($flags, 'info', 'png_iend', '未在前 8MB 内找到 PNG 的 IEND 结束块（文件较大或结构特殊）');
            } elseif ($iendEnd === null) {
                self::flag($flags, 'warn', 'png_iend', '未找到 PNG 的 IEND 结束块，文件可能已截断');
            } elseif ($size > $iendEnd) {
                $trailing = $size - $iendEnd;
                self::flag($flags, 'warn', 'png_trailing', 'PNG 在 IEND 结束块之后还有 ' . $trailing . ' 字节附加数据（从文件偏移 ' . self::off($iendEnd) . ' 开始）');
            }
        } elseif ($type === 'jpeg') {
            $eoiAbs = null;
            if ($full) {
                $p = strrpos($head, "\xFF\xD9");
                if ($p !== false) $eoiAbs = $p + 2;
            } else {
                if ($tail !== '') {
                    $p = strrpos($tail, "\xFF\xD9");
                    if ($p !== false) $eoiAbs = $tailAbs + $p + 2;
                }
                if ($eoiAbs === null) {
                    $p = strrpos($head, "\xFF\xD9");
                    if ($p !== false) $eoiAbs = $p + 2;
                }
            }
            if ($eoiAbs === null) {
                if ($full) self::flag($flags, 'warn', 'jpeg_eoi', '未找到 JPEG 的 EOI 结束标记（FF D9），文件可能已截断');
            } elseif ($size > $eoiAbs) {
                $trailing = $size - $eoiAbs;
                self::flag($flags, 'warn', 'jpeg_trailing', 'JPEG 在 EOI 结束标记之后还有 ' . $trailing . ' 字节附加数据（从文件偏移 ' . self::off($eoiAbs) . ' 开始）');
            }
        } elseif ($type === 'gif') {
            $last = $tail !== '' ? substr($tail, -1) : ($full ? substr($head, -1) : '');
            if ($last !== '' && $last !== "\x3B") {
                self::flag($flags, 'warn', 'gif_trailer', 'GIF 末尾不是标准的 0x3B 结束符（可能被截断或尾部追加了数据）');
            }
        } elseif ($type === 'webp') {
            if (strlen($head) >= 8) {
                $declared = (int) unpack('V', substr($head, 4, 4))[1] + 8;
                if ($declared > 0 && $declared < $size) {
                    self::flag($flags, 'warn', 'webp_trailing', 'WebP 的 RIFF 声明长度比实际文件小 ' . ($size - $declared) . ' 字节（尾部存在附加数据）');
                } elseif ($declared > $size) {
                    self::flag($flags, 'warn', 'webp_truncated', 'WebP 文件不完整：RIFF 声明长度大于实际文件大小');
                }
            }
        } elseif ($type === 'bmp') {
            if (strlen($head) >= 6) {
                $declared = (int) unpack('V', substr($head, 2, 4))[1];
                if ($declared > 0 && $declared < $size) {
                    self::flag($flags, 'warn', 'bmp_trailing', 'BMP 文件头声明大小比实际文件小 ' . ($size - $declared) . ' 字节（尾部存在附加数据）');
                }
            }
        } elseif ($type === 'pdf') {
            $probe = $head . "\n" . $tail;
            if (preg_match('/\/JavaScript\b/i', $probe)) self::flag($flags, 'warn', 'pdf_js', 'PDF 内含 JavaScript 代码（/JavaScript），请谨慎打开');
            elseif (preg_match('/\/JS(?![A-Za-z])/i', $probe)) self::flag($flags, 'warn', 'pdf_js', 'PDF 内含 JavaScript 动作（/JS），请谨慎打开');
            if (preg_match('/\/EmbeddedFile\b/i', $probe)) self::flag($flags, 'warn', 'pdf_embedded', 'PDF 内含嵌入文件（/EmbeddedFile），请确认附件内容');
            if (preg_match('/\/Launch\b/i', $probe)) self::flag($flags, 'danger', 'pdf_launch', 'PDF 含自动启动外部程序动作（/Launch）');
            if (preg_match('/\/OpenAction\b/i', $probe)) self::flag($flags, 'info', 'pdf_openaction', 'PDF 定义了打开时自动执行的动作（/OpenAction）');
        } elseif ($type === 'svg') {
            $probe = $head . $tail;
            if (preg_match('/<script\b/i', $probe)) self::flag($flags, 'danger', 'svg_script', 'SVG 内含 <script> 脚本标签，浏览器打开时可能执行代码');
            if (preg_match('/\son[a-z]+\s*=/i', $probe)) self::flag($flags, 'warn', 'svg_event', 'SVG 内含事件属性（onload/onclick 等），可能执行脚本');
            if (preg_match('/javascript:/i', $probe)) self::flag($flags, 'warn', 'svg_jsurl', 'SVG 内含 javascript: 链接');
        }
    }

    private static function scanEmbedded(string $detected, string $head, string $tail, int $tailAbs, bool $full, array &$flags): void
    {
        $chunks = [];
        if ($full) {
            $chunks[] = ['off' => 0, 'data' => $head];
        } else {
            $chunks[] = ['off' => 0, 'data' => $head];
            if ($tail !== '') {
                $headLen = strlen($head);
                $overlap = $tailAbs < $headLen ? ($headLen - $tailAbs) : 0;
                if ($overlap < strlen($tail)) {
                    $chunks[] = ['off' => $tailAbs + $overlap, 'data' => substr($tail, $overlap)];
                }
            }
        }
        $isArchive = in_array($detected, self::ARCHIVE_TYPES, true);
        $isExe = in_array($detected, self::EXE_TYPES, true);

        foreach ($chunks as $chunk) {
            $data = $chunk['data'];
            $base = $chunk['off'];
            $len = strlen($data);
            if ($len === 0) continue;

            // 内嵌 Windows PE（校验 COFF machine，降低误报）
            $search = 0;
            $hits = 0;
            while (($p = strpos($data, "PE\0\0", $search)) !== false && $hits < 2) {
                $search = $p + 4;
                $abs = $base + $p;
                if ($detected === 'exe' && $abs === 0) continue;
                if ($p + 6 > $len) continue;
                $machine = (int) unpack('v', substr($data, $p + 4, 2))[1];
                if (!in_array($machine, self::PE_MACHINES, true)) continue;
                $hits++;
                self::flag($flags, 'danger', 'embedded_pe', '检测到内嵌的 Windows PE 可执行文件头（PE\\0\\0），位于文件偏移 ' . self::off($abs));
            }

            // 内嵌 ELF
            if (!($detected === 'elf' && $base === 0)) {
                $p = strpos($data, "\x7FELF");
                if ($p !== false) {
                    $abs = $base + $p;
                    if ($abs > 0) self::flag($flags, 'danger', 'embedded_elf', '检测到内嵌的 Linux ELF 可执行文件头（\\x7FELF），位于文件偏移 ' . self::off($abs));
                }
            }

            if (!$isArchive) {
                // 内嵌 ZIP / RAR / 7Z
                $p = strpos($data, "PK\x03\x04");
                if ($p !== false) {
                    self::flag($flags, 'danger', 'embedded_zip', '检测到内嵌的 ZIP 压缩包数据（PK\\x03\\x04），位于文件偏移 ' . self::off($base + $p));
                }
                $p = strpos($data, "Rar!\x1A\x07");
                if ($p !== false) {
                    self::flag($flags, 'danger', 'embedded_rar', '检测到内嵌的 RAR 压缩包数据，位于文件偏移 ' . self::off($base + $p));
                }
                $p = strpos($data, "7z\xBC\xAF\x27\x1C");
                if ($p !== false) {
                    self::flag($flags, 'danger', 'embedded_7z', '检测到内嵌的 7-Zip 压缩包数据，位于文件偏移 ' . self::off($base + $p));
                }
            }

            if (!in_array($detected, ['text', 'svg', 'script', 'php'], true) && !$isExe) {
                $p = stripos($data, '<?php');
                if ($p !== false) {
                    self::flag($flags, 'danger', 'embedded_php', '检测到内嵌的 PHP 代码标记（<?php），位于文件偏移 ' . self::off($base + $p));
                }
            }
        }
    }

    private static function off(int $n): string
    {
        return sprintf('0x%X（%d 字节）', $n, $n);
    }

    private static function fmtBytes(int $n): string
    {
        if ($n >= 1048576) return round($n / 1048576, 2) . ' MB';
        if ($n >= 1024) return round($n / 1024, 1) . ' KB';
        return $n . ' B';
    }
}
