<?php
/**
 * 统一账号抽象：个人账号（user）与组织账号（org）
 *
 * 两类账号在关注、私信、搜索里的引用格式与校验都走这里，避免每个入口各写一套：
 *   · 个人账号引用 = 用户名（兼容旧链接 /‌api/dm/history?with=alice），也接受 u:用户名
 *   · 组织账号引用 = org:slug
 *   · 内部主键 key = u:<users.id> / o:<orgs.id>，供消息、会话分组与前端比较
 *   · available：个人账号非 banned；组织账号必须 active（待审核 / 驳回 / 停用 / 解散都不可社交）
 */
class Accounts
{
    public const TYPE_USER = 'user';
    public const TYPE_ORG  = 'org';

    /** 解析引用字符串，不查库 */
    public static function parseRef(string $ref): array
    {
        $ref = trim($ref);
        if ($ref === '') return ['type' => '', 'value' => ''];
        if (preg_match('/^org:(.+)$/i', $ref, $m)) {
            return ['type' => self::TYPE_ORG, 'value' => trim($m[1])];
        }
        if (preg_match('/^(?:u|user):(.+)$/i', $ref, $m)) {
            return ['type' => self::TYPE_USER, 'value' => trim($m[1])];
        }
        return ['type' => self::TYPE_USER, 'value' => $ref];
    }

    public static function refOf(array $account): string
    {
        if (($account['type'] ?? '') === self::TYPE_ORG) {
            return 'org:' . (string) ($account['slug'] ?? '');
        }
        return (string) ($account['username'] ?? '');
    }

    public static function keyOf(array $account): string
    {
        return (($account['type'] ?? '') === self::TYPE_ORG ? 'o:' : 'u:') . (int) ($account['id'] ?? 0);
    }

    /** 按引用取账号；缺失/无效/不存在统一抛错（400 / 404） */
    public static function requireAccount(string $ref): array
    {
        $parsed = self::parseRef($ref);
        if ($parsed['type'] === '') fail('缺少账号参数', 400);
        $acc = $parsed['type'] === self::TYPE_ORG
            ? self::findOrg($parsed['value'])
            : self::findUser($parsed['value']);
        if (!$acc) {
            fail($parsed['type'] === self::TYPE_ORG ? '组织不存在' : '用户不存在', 404);
        }
        return $acc;
    }

    /** 按类型+数字 id 取账号（会话分组用），已解散组织返回 null */
    public static function findById(string $type, int $id): ?array
    {
        if ($id <= 0) return null;
        if ($type === self::TYPE_ORG) {
            Orgs::ensureSchema();
            $o = DB::one('SELECT * FROM orgs WHERE id = ?', [$id]);
            if (!$o || ($o['status'] ?? '') === 'dissolved') return null;
            return self::fromOrg($o);
        }
        $u = DB::one('SELECT id, username, role, avatar, bio, signature, status, points FROM users WHERE id = ?', [$id]);
        return $u ? self::fromUser($u) : null;
    }

    public static function findUser(string $username): ?array
    {
        $u = DB::one(
            'SELECT id, username, role, avatar, bio, signature, status, points FROM users WHERE username = ?',
            [$username]
        );
        return $u ? self::fromUser($u) : null;
    }

    public static function findOrg(string $slug): ?array
    {
        Orgs::ensureSchema();
        $o = DB::one('SELECT * FROM orgs WHERE slug = ?', [$slug]);
        if (!$o || ($o['status'] ?? '') === 'dissolved') return null;
        return self::fromOrg($o);
    }

    public static function fromUser(array $u): array
    {
        $status = (string) ($u['status'] ?? 'active');
        $username = (string) $u['username'];
        return [
            'type'      => self::TYPE_USER,
            'id'        => (int) $u['id'],
            'ref'       => $username,
            'key'       => 'u:' . (int) $u['id'],
            'username'  => $username,
            'name'      => $username,
            'avatar'    => $u['avatar'] ?: null,
            'role'      => (string) ($u['role'] ?: 'user'),
            'bio'       => (string) ($u['bio'] ?? ''),
            'signature' => $u['signature'] ?? null,
            'points'    => (int) ($u['points'] ?? 0),
            'status'    => $status,
            'available' => $status === 'active',
            'url'       => 'user.html?u=' . rawurlencode($username),
        ];
    }

    public static function fromOrg(array $o): array
    {
        $status = (string) ($o['status'] ?? 'pending');
        $slug = (string) $o['slug'];
        return [
            'type'      => self::TYPE_ORG,
            'id'        => (int) $o['id'],
            'ref'       => 'org:' . $slug,
            'key'       => 'o:' . (int) $o['id'],
            'slug'      => $slug,
            'name'      => (string) $o['name'],
            'avatar'    => $o['avatar'] ?: null,
            'kind'      => (string) ($o['kind'] ?? 'other'),
            'kindLabel' => Orgs::kindLabel((string) ($o['kind'] ?? 'other')),
            'color'     => (string) ($o['color'] ?: '#7c5cff'),
            'bio'       => (string) ($o['intro'] ?? ''),
            'status'    => $status,
            'available' => $status === 'active',
            'url'       => 'org.html?o=' . rawurlencode($slug),
        ];
    }

    /** 输出给前端的统一账号结构（保留用户旧字段 username/role/avatar/id） */
    public static function publicAccount(array $a): array
    {
        $out = [
            'type'   => $a['type'],
            'id'     => (int) $a['id'],
            'ref'    => $a['ref'],
            'key'    => $a['key'],
            'name'   => $a['name'],
            'avatar' => $a['avatar'],
            'bio'    => $a['bio'],
            'url'    => $a['url'],
        ];
        if ($a['type'] === self::TYPE_ORG) {
            $out['slug'] = $a['slug'];
            $out['kind'] = $a['kind'];
            $out['kindLabel'] = $a['kindLabel'];
            $out['color'] = $a['color'];
            $out['role'] = 'org';
            $out['status'] = $a['status'];
        } else {
            $out['username'] = $a['username'];
            $out['role'] = $a['role'];
            $out['signature'] = $a['signature'];
            $out['points'] = $a['points'];
            $out['status'] = $a['status'];
        }
        return $out;
    }

    /**
     * 一个账号是否由当前登录用户本人掌控：
     *   · 个人账号 = 自己本人
     *   · 组织账号 = 自己是在任负责人/管理员（普通成员不算；站内 admin 也不直接算，避免冒用组织身份）
     * 私信里不允许给本人掌控的账号发消息（个人↔自己的组织 / 自己管理的多个组织）。
     */
    public static function controlledBy(?array $user, array $account): bool
    {
        if (!$user) return false;
        $uid = (int) $user['id'];
        if ($account['type'] === self::TYPE_USER) {
            return (int) $account['id'] === $uid;
        }
        try {
            if (class_exists('Orgs')) Orgs::ensureSchema();
            $role = Orgs::roleOf((int) $account['id'], $uid);
        } catch (Throwable $e) {
            return false;
        }
        return $role === 'owner' || $role === 'admin';
    }
}
