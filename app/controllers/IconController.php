<?php
/**
 * 图标库接口
 * · 前台：GET site/icons —— 图标选择器与页面渲染用的自定义图标清单
 * · 后台：admin/icons 系列 —— 增删改、启停、图片上传
 */

class IconController
{
    /** 前台清单：只给启用中的自定义图标 */
    public static function publicIndex(array $p): void
    {
        // 图标属于页面渲染素材，跟着页面缓存走即可，但不要被浏览器长期缓存
        header('Cache-Control: private, max-age=0, must-revalidate');
        json_out(['icons' => Icons::publicList()]);
    }

    public static function index(array $p): void
    {
        require_staff();
        $icons = Icons::all();
        $stats = ['total' => count($icons), 'enabled' => 0, 'disabled' => 0, 'svg' => 0, 'image' => 0, 'emoji' => 0];
        foreach ($icons as $it) {
            $it['enabled'] ? $stats['enabled']++ : $stats['disabled']++;
            if (isset($stats[$it['kind']])) $stats[$it['kind']]++;
        }
        json_out(['icons' => $icons, 'stats' => $stats]);
    }

    public static function create(array $p): void
    {
        require_admin();
        $item = Icons::create(json_input());
        audit_log('icon.create', 'icon:' . $item['name'], $item['label']);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function update(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $item = Icons::update($id, json_input());
        audit_log('icon.update', 'icon:' . $item['name'], $item['label']);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function destroy(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        Icons::destroy($id);
        audit_log('icon.delete', 'icon:' . $id);
        json_out(['ok' => true]);
    }

    /** 只切换启用状态，不动图形与文案 */
    public static function toggle(array $p): void
    {
        require_admin();
        $id = (int) ($p['id'] ?? 0);
        $on = b_inp('enabled', true);
        $item = Icons::setEnabled($id, $on);
        audit_log('icon.' . ($on ? 'enable' : 'disable'), 'icon:' . $item['name']);
        json_out(['ok' => true, 'item' => $item]);
    }

    /** 上传图片图标（multipart），返回可存进 payload 的相对路径 */
    public static function upload(array $p): void
    {
        require_admin();
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            throw new ApiError('请选择要上传的图标图片', 400);
        }
        $item = Icons::saveImage($_FILES['file']);
        json_out(['ok' => true, 'url' => $item['url']]);
    }
}
