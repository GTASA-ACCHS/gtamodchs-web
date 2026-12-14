<?php
/**
 * 卡片背景包接口
 * · 前台：GET site/backgrounds —— 分类 / 板块卡片用的背景包清单
 * · 后台：admin/backgrounds 系列 —— 上传、增删改、启停（内置包只读）
 */

class BackgroundsController
{
    public static function publicIndex(array $p): void
    {
        header('Cache-Control: private, max-age=0, must-revalidate');
        json_out(['items' => Backgrounds::publicList()]);
    }

    public static function index(array $p): void
    {
        require_staff();
        $items = Backgrounds::all();
        $stats = ['total' => count($items), 'builtin' => 0, 'custom' => 0, 'withCut' => 0, 'disabled' => 0];
        foreach ($items as $it) {
            $it['source'] === 'builtin' ? $stats['builtin']++ : $stats['custom']++;
            if (!empty($it['cut'])) $stats['withCut']++;
            if (empty($it['enabled'])) $stats['disabled']++;
        }
        json_out(['items' => $items, 'stats' => $stats]);
    }

    public static function upload(array $p): void
    {
        require_admin();
        if (empty($_FILES['file']) || !is_array($_FILES['file'])) {
            throw new ApiError('请选择要上传的图片', 400);
        }
        json_out(['ok' => true] + Backgrounds::saveImage($_FILES['file']));
    }

    public static function create(array $p): void
    {
        require_admin();
        $item = Backgrounds::create(json_input());
        audit_log('bg.create', 'bg:' . $item['id'], $item['label']);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function update(array $p): void
    {
        require_admin();
        $id = self::dbId($p);
        $item = Backgrounds::update($id, json_input());
        audit_log('bg.update', 'bg:c' . $id, $item['label']);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function toggle(array $p): void
    {
        require_admin();
        $id = self::dbId($p);
        $on = b_inp('enabled', true);
        $item = Backgrounds::setEnabled($id, $on);
        audit_log('bg.' . ($on ? 'enable' : 'disable'), 'bg:c' . $id);
        json_out(['ok' => true, 'item' => $item]);
    }

    public static function destroy(array $p): void
    {
        require_admin();
        $id = self::dbId($p);
        Backgrounds::destroy($id);
        audit_log('bg.delete', 'bg:c' . $id);
        json_out(['ok' => true]);
    }

    /** 路由里的 id：内置包（gtavc）只读，自定义包形如 c3 */
    private static function dbId(array $p): int
    {
        $raw = (string) ($p['id'] ?? '');
        if (!preg_match('/^c(\d{1,10})$/', $raw, $m)) {
            throw new ApiError('内置背景包由代码提供，不能修改或删除', 403);
        }
        return (int) $m[1];
    }
}
