<?php
/**
 * 表情包接口
 * · 前台：GET site/stickers —— 表情选择器与内容渲染用的启用清单
 * · 后台：admin/stickers 系列 —— 上传、ZIP 导入、编辑、启停、删除
 */

class StickerController
{
    public static function publicIndex(array $p): void
    {
        header('Cache-Control: private, max-age=0, must-revalidate');
        json_out(['stickers' => Stickers::publicList()]);
    }

    public static function index(array $p): void
    {
        require_staff();
        $items = Stickers::all();
        $groups = [];
        $enabled = 0;
        foreach ($items as $it) {
            if ($it['enabled']) $enabled++;
            $g = $it['group'] !== '' ? $it['group'] : '默认';
            $groups[$g] = true;
        }
        json_out([
            'items' => $items,
            'stats' => [
                'total'    => count($items),
                'enabled'  => $enabled,
                'disabled' => count($items) - $enabled,
                'groups'   => count($groups),
            ],
        ]);
    }

    /** 单文件上传（multipart：file + group） */
    public static function upload(array $p): void
    {
        require_admin();
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            throw new ApiError('请选择要上传的表情图片', 400);
        }
        $group = trim((string) ($_POST['group'] ?? ''));
        $item = Stickers::saveUploaded($_FILES['file'], $group);
        audit_log('sticker.upload', 'sticker:' . $item['name'], $item['label'] . '（' . $item['group'] . '）');
        json_out(['ok' => true, 'item' => $item]);
    }

    /** ZIP 批量导入（multipart：file + group） */
    public static function importZip(array $p): void
    {
        require_admin();
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            throw new ApiError('请选择要导入的 ZIP 压缩包', 400);
        }
        $group = trim((string) ($_POST['group'] ?? ''));
        $result = Stickers::importZip($_FILES['file'], $group);
        audit_log(
            'sticker.import_zip',
            'zip',
            '导入 ' . (int) $result['imported'] . ' 个，跳过 ' . count($result['skipped']) . ' 个'
        );
        json_out(['ok' => true, 'imported' => $result['imported'], 'items' => $result['items'], 'skipped' => $result['skipped']]);
    }

    public static function update(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $item = Stickers::update($id, json_input());
        audit_log('sticker.update', 'sticker:' . $item['name'], $item['label'] . '（' . $item['group'] . '）');
        json_out(['ok' => true, 'item' => $item]);
    }

    /** 替换表情图片（multipart：file），其余资料不变 */
    public static function replaceImage(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            throw new ApiError('请选择要上传的表情图片', 400);
        }
        $item = Stickers::replaceImage($id, $_FILES['file']);
        audit_log('sticker.image', 'sticker:' . $item['name'], $item['url']);
        json_out(['ok' => true, 'url' => $item['url'], 'item' => $item]);
    }

    public static function toggle(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $on = b_inp('enabled', true);
        $item = Stickers::setEnabled($id, $on);
        audit_log('sticker.' . ($on ? 'enable' : 'disable'), 'sticker:' . $item['name']);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function destroy(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        Stickers::destroy($id);
        audit_log('sticker.delete', 'sticker:' . $id);
        json_out(['ok' => true]);
    }
}
