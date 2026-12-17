<?php
/**
 * 管理后台：私信内容管理（仅管理员）
 *
 * 隐私边界：私信属于用户私密通信，这里只对 admin 开放，版主不可访问。
 * 能力：按账号对聚合会话列表、搜索消息内容 / 参与者、查看完整对话、隐藏 / 恢复违规消息。
 * 隐藏（hidden）后前台按 DmController::formatMessage 的口径不再展示正文；
 * 已撤回（recalled）消息保留撤回状态，不允许后台恢复。
 */
class AdminDmController
{
    private static function like(string $q): string
    {
        return '%' . str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $q) . '%';
    }

    private static function canonicalSql(string $alias = 'm'): array
    {
        $less = "({$alias}.sender_type < {$alias}.receiver_type OR ({$alias}.sender_type = {$alias}.receiver_type AND {$alias}.sender_id < {$alias}.receiver_id))";
        return [
            'a_type' => "CASE WHEN {$less} THEN {$alias}.sender_type ELSE {$alias}.receiver_type END",
            'a_id'   => "CASE WHEN {$less} THEN {$alias}.sender_id ELSE {$alias}.receiver_id END",
            'b_type' => "CASE WHEN {$less} THEN {$alias}.receiver_type ELSE {$alias}.sender_type END",
            'b_id'   => "CASE WHEN {$less} THEN {$alias}.receiver_id ELSE {$alias}.sender_id END",
        ];
    }

    /** @return array{0:string,1:int} [user|org, id] */
    private static function parseKey(string $key): array
    {
        if (!preg_match('/^([uo]):([1-9]\d*)$/', trim($key), $m)) fail('账号参数无效');
        return [$m[1] === 'o' ? Accounts::TYPE_ORG : Accounts::TYPE_USER, (int) $m[2]];
    }

    private static function keyOf(string $type, int $id): string
    {
        return ($type === Accounts::TYPE_ORG ? 'o:' : 'u:') . $id;
    }

    private static function accountByKey(string $key): array
    {
        try {
            [$type, $id] = self::parseKey($key);
        } catch (Throwable $e) {
            return ['key' => $key, 'type' => 'user', 'id' => 0, 'ref' => '', 'name' => '未知账号', 'username' => null, 'avatar' => null, 'role' => 'user', 'url' => '', 'status' => 'missing', 'missing' => true];
        }
        $acc = Accounts::findById($type, $id);
        if ($acc) {
            return [
                'key'      => $key,
                'type'     => $type,
                'id'       => $id,
                'ref'      => (string) $acc['ref'],
                'name'     => (string) $acc['name'],
                'username' => $type === Accounts::TYPE_USER ? (string) ($acc['username'] ?? $acc['name']) : null,
                'avatar'   => $acc['avatar'] ?? null,
                'role'     => (string) ($acc['role'] ?? ($type === Accounts::TYPE_ORG ? 'org' : 'user')),
                'url'      => (string) $acc['url'],
                'status'   => (string) ($acc['status'] ?? 'active'),
                'missing'  => false,
            ];
        }
        return [
            'key'      => $key,
            'type'     => $type,
            'id'       => $id,
            'ref'      => $type === Accounts::TYPE_ORG ? 'org:#' . $id : '#' . $id,
            'name'     => $type === Accounts::TYPE_ORG ? '已解散组织 #' . $id : '已注销用户 #' . $id,
            'username' => null,
            'avatar'   => null,
            'role'     => $type === Accounts::TYPE_ORG ? 'org' : 'user',
            'url'      => '',
            'status'   => 'missing',
            'missing'  => true,
        ];
    }

    private static function preview(array $m): string
    {
        $st = (string) ($m['status'] ?? 'visible');
        if ($st === 'recalled') return '[已撤回]';
        if ($st === 'hidden' || $st === 'deleted') return '[已隐藏]';
        if (($m['msg_type'] ?? 'text') === 'image') return '[图片]';
        $text = trim(DmCrypto::decryptOrRaw((string) ($m['content'] ?? '')));
        if ($text === '') return '[空消息]';
        return mb_strlen($text, 'UTF-8') > 70 ? mb_substr($text, 0, 70, 'UTF-8') . '…' : $text;
    }

    /* ============================================================
       会话列表
       ============================================================ */

    public static function conversations(array $p): void
    {
        require_admin();
        DmController::ensureSchema();
        [$page, $size, $offset] = page_params(20, 100);

        $q = trim(s_inp('q', 80));
        $sql = self::canonicalSql('m');
        $aggSql = "SELECT t.a_type, t.a_id, t.b_type, t.b_id,
                          COUNT(*) AS total,
                          COALESCE(SUM(CASE WHEN t.status <> 'visible' THEN 1 ELSE 0 END), 0) AS hidden_count,
                          MAX(t.id) AS last_id,
                          MAX(t.created_at) AS last_at,
                          MIN(t.created_at) AS first_at
                   FROM (
                     SELECT m.id, m.created_at, m.status,
                            {$sql['a_type']} AS a_type, {$sql['a_id']} AS a_id,
                            {$sql['b_type']} AS b_type, {$sql['b_id']} AS b_id
                     FROM messages m
                   ) t
                   GROUP BY t.a_type, t.a_id, t.b_type, t.b_id
                   ORDER BY MAX(t.id) DESC";

        $all = DB::all($aggSql);

        if ($q !== '') {
            $like = self::like($q);
            $matchedPairs = [];
            // 正文已加密存储，无法用 SQL LIKE 直接检索内容：取出候选项在 PHP 里解密后匹配
            // （图片消息仍按 image_key / 文件名匹配，与原来一致）
            $scan = DB::all(
                "SELECT {$sql['a_type']} AS a_type, {$sql['a_id']} AS a_id,
                        {$sql['b_type']} AS b_type, {$sql['b_id']} AS b_id,
                        m.content, m.msg_type, m.image_key
                 FROM messages m"
            );
            $needle = mb_strtolower($q, 'UTF-8');
            foreach ($scan as $r) {
                $hit = false;
                $imageKey = (string) ($r['image_key'] ?? '');
                if ($imageKey !== '' && mb_stripos($imageKey, $q, 0, 'UTF-8') !== false) $hit = true;
                if (!$hit && ($r['msg_type'] ?? 'text') !== 'image') {
                    $text = DmCrypto::decryptOrRaw((string) ($r['content'] ?? ''));
                    if ($text !== '' && mb_stripos($text, $needle, 0, 'UTF-8') !== false) $hit = true;
                }
                if ($hit) $matchedPairs[$r['a_type'] . ':' . $r['a_id'] . '|' . $r['b_type'] . ':' . $r['b_id']] = true;
            }

            $matchedAccounts = [];
            try {
                foreach (DB::all("SELECT id FROM users WHERE username LIKE ? ESCAPE '!' OR email LIKE ? ESCAPE '!' OR bio LIKE ? ESCAPE '!'", [$like, $like, $like]) as $u) {
                    $matchedAccounts['u:' . (int) $u['id']] = true;
                }
            } catch (Throwable $e) {}
            try {
                foreach (DB::all("SELECT id FROM orgs WHERE name LIKE ? ESCAPE '!' OR slug LIKE ? ESCAPE '!'", [$like, $like]) as $o) {
                    $matchedAccounts['o:' . (int) $o['id']] = true;
                }
            } catch (Throwable $e) {}

            $all = array_values(array_filter($all, static function ($r) use ($matchedPairs, $matchedAccounts) {
                $pk = $r['a_type'] . ':' . $r['a_id'] . '|' . $r['b_type'] . ':' . $r['b_id'];
                if (isset($matchedPairs[$pk])) return true;
                if (isset($matchedAccounts[$r['a_type'] . ':' . $r['a_id']])) return true;
                if (isset($matchedAccounts[$r['b_type'] . ':' . $r['b_id']])) return true;
                return false;
            }));
        }

        $total = count($all);
        $pageRows = array_slice($all, $offset, $size);

        // 批量取本页会话的最后一条消息
        $lastIds = array_values(array_unique(array_map(static fn($r) => (int) $r['last_id'], $pageRows)));
        $lastMap = [];
        if ($lastIds) {
            $ph = implode(',', array_fill(0, count($lastIds), '?'));
            foreach (DB::all("SELECT * FROM messages WHERE id IN ({$ph})", $lastIds) as $m) {
                $lastMap[(int) $m['id']] = $m;
            }
        }

        $accCache = [];
        $getAcc = static function (string $key) use (&$accCache) {
            if (!isset($accCache[$key])) $accCache[$key] = self::accountByKey($key);
            return $accCache[$key];
        };

        $items = [];
        foreach ($pageRows as $r) {
            $aKey = self::keyOf($r['a_type'], (int) $r['a_id']);
            $bKey = self::keyOf($r['b_type'], (int) $r['b_id']);
            $a = $getAcc($aKey);
            $b = $getAcc($bKey);
            $lm = $lastMap[(int) $r['last_id']] ?? null;
            $senderKey = '';
            if ($lm) {
                $st = ($lm['sender_type'] ?? 'user') === Accounts::TYPE_ORG ? 'o:' : 'u:';
                $senderKey = $st . (int) $lm['sender_id'];
            }
            $items[] = [
                'pairKey'     => $aKey . '|' . $bKey,
                'a'           => $a,
                'b'           => $b,
                'total'       => (int) $r['total'],
                'hiddenCount' => (int) $r['hidden_count'],
                'firstAt'     => (string) $r['first_at'],
                'lastAt'      => (string) $r['last_at'],
                'lastMessage' => $lm ? [
                    'id'          => (int) $lm['id'],
                    'senderKey'   => $senderKey,
                    'senderType'  => (string) ($lm['sender_type'] ?? 'user'),
                    'senderId'    => (int) ($lm['sender_id'] ?? 0),
                    'msgType'     => (string) (($lm['msg_type'] ?? 'text') === 'image' ? 'image' : 'text'),
                    'status'      => (string) ($lm['status'] ?? 'visible'),
                    'preview'     => self::preview($lm),
                    'isRead'      => (bool) ($lm['is_read'] ?? false),
                    'createdAt'   => (string) ($lm['created_at'] ?? ''),
                ] : null,
            ];
        }

        json_out([
            'items'    => $items,
            'total'    => $total,
            'page'     => $page,
            'pageSize' => $size,
            'pages'    => max(1, (int) ceil($total / $size)),
        ]);
    }

    /* ============================================================
       对话详情（管理员可查看全部状态消息的原文）
       ============================================================ */

    public static function thread(array $p): void
    {
        require_admin();
        DmController::ensureSchema();

        $aKey = trim(s_inp('a', 20));
        $bKey = trim(s_inp('b', 20));
        [$aType, $aId] = self::parseKey($aKey);
        [$bType, $bId] = self::parseKey($bKey);
        if ($aKey === $bKey) fail('对话双方不能相同');

        $before = max(0, i_inp('before', 0));
        $limit = 50;

        $pairSql = '((sender_type = ? AND sender_id = ? AND receiver_type = ? AND receiver_id = ?)
                  OR (sender_type = ? AND sender_id = ? AND receiver_type = ? AND receiver_id = ?))';
        $pairParams = [$aType, $aId, $bType, $bId, $bType, $bId, $aType, $aId];

        $total = (int) DB::val("SELECT COUNT(*) FROM messages WHERE {$pairSql}", $pairParams);
        $where = $pairSql;
        $params = $pairParams;
        if ($before > 0) {
            $where .= ' AND id < ?';
            $params[] = $before;
        }
        $rows = DB::all(
            "SELECT * FROM messages WHERE {$where} ORDER BY id DESC LIMIT " . ($limit + 1),
            $params
        );
        $hasMore = count($rows) > $limit;
        if ($hasMore) array_pop($rows);
        $rows = array_reverse($rows);

        $accCache = [];
        $getAcc = static function (string $type, int $id) use (&$accCache) {
            $k = self::keyOf($type, $id);
            if (!isset($accCache[$k])) $accCache[$k] = self::accountByKey($k);
            return $accCache[$k];
        };

        $messages = [];
        foreach ($rows as $m) {
            $sType = ($m['sender_type'] ?? 'user') === Accounts::TYPE_ORG ? Accounts::TYPE_ORG : Accounts::TYPE_USER;
            $rType = ($m['receiver_type'] ?? 'user') === Accounts::TYPE_ORG ? Accounts::TYPE_ORG : Accounts::TYPE_USER;
            $sender = $getAcc($sType, (int) $m['sender_id']);
            $receiver = $getAcc($rType, (int) $m['receiver_id']);
            $msgType = (($m['msg_type'] ?? 'text') === 'image') ? 'image' : 'text';
            $imageKey = (string) ($m['image_key'] ?? '');
            $imageUrl = '';
            if ($msgType === 'image' && $imageKey !== '') {
                try { $imageUrl = UploadController::imageUrl($imageKey); } catch (Throwable $e) { $imageUrl = ''; }
            }
            $messages[] = [
                'id'         => (int) $m['id'],
                'senderKey'  => $sender['key'],
                'receiverKey'=> $receiver['key'],
                'sender'     => $sender,
                'receiver'   => $receiver,
                'content'    => DmCrypto::decryptOrRaw((string) ($m['content'] ?? '')),
                'msgType'    => $msgType,
                'imageKey'   => $imageKey,
                'imageUrl'   => $imageUrl,
                'status'     => (string) ($m['status'] ?? 'visible'),
                'isRead'     => (bool) ($m['is_read'] ?? false),
                'recalledAt' => $m['recalled_at'] ?? null,
                'createdAt'  => (string) ($m['created_at'] ?? ''),
            ];
        }

        json_out([
            'a'        => self::accountByKey($aKey),
            'b'        => self::accountByKey($bKey),
            'messages' => $messages,
            'total'    => $total,
            'hasMore'  => $hasMore,
        ]);
    }

    /** 后台隐藏 / 恢复单条私信 */
    public static function setMessageStatus(array $p): void
    {
        require_admin();
        DmController::ensureSchema();
        $id = (int) ($p['id'] ?? 0);
        $status = s_inp('status', 20);
        if (!in_array($status, ['visible', 'hidden'], true)) fail('状态不合法');

        $m = DB::one('SELECT * FROM messages WHERE id = ?', [$id]);
        if (!$m) fail('消息不存在', 404);
        $old = (string) ($m['status'] ?? 'visible');
        if ($old === 'recalled') fail('已撤回的消息不能修改状态', 409);
        if ($old === $status) {
            json_out(['ok' => true, 'status' => $status]);
        }

        DB::exec('UPDATE messages SET status = ? WHERE id = ?', [$status, $id]);
        $pair = self::keyOf((string) ($m['sender_type'] ?? 'user') === Accounts::TYPE_ORG ? Accounts::TYPE_ORG : Accounts::TYPE_USER, (int) $m['sender_id'])
            . ' ↔ ' . self::keyOf((string) ($m['receiver_type'] ?? 'user') === Accounts::TYPE_ORG ? Accounts::TYPE_ORG : Accounts::TYPE_USER, (int) $m['receiver_id']);
        audit_log($status === 'hidden' ? 'dm.hide' : 'dm.restore', 'message:' . $id, '会话 ' . $pair . ' · ' . $old . ' → ' . $status);
        json_out(['ok' => true, 'status' => $status]);
    }
}
