<?php
/**
 * 极简路由：支持 {param} 占位与 405 区分
 */
class Router
{
    private static array $routes = [];

    public static function add(string $method, string $pattern, callable $handler): void
    {
        $regex = '#^' . preg_replace('/\{([a-zA-Z_]+)\}/', '(?P<$1>[^/]+)', trim($pattern, '/')) . '$#';
        self::$routes[] = ['method' => strtoupper($method), 'regex' => $regex, 'handler' => $handler, 'pattern' => $pattern];
    }

    public static function get(string $p, callable $h): void { self::add('GET', $p, $h); }
    public static function post(string $p, callable $h): void { self::add('POST', $p, $h); }
    public static function patch(string $p, callable $h): void { self::add('PATCH', $p, $h); }
    public static function delete(string $p, callable $h): void { self::add('DELETE', $p, $h); }

    public static function dispatch(string $method, string $path): void
    {
        $path = trim($path, '/');
        $method = strtoupper($method);
        $pathMatched = false;

        foreach (self::$routes as $r) {
            if (!preg_match($r['regex'], $path, $m)) continue;
            $pathMatched = true;
            if ($r['method'] !== $method) continue;

            $params = [];
            foreach ($m as $k => $v) {
                if (!is_int($k)) $params[$k] = $v;
            }
            ($r['handler'])($params);
            return;
        }

        if ($pathMatched) fail('请求方法不被支持', 405);
        fail('接口不存在', 404);
    }
}
