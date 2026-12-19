<?php
/**
 * 极简路由：支持 {param} 占位与 405 区分
 */
class Router
{
    private static array $routes = [];

    /* 处理器故意不声明 callable：字符串 'XxxController::method' 在类型检查时
       就会触发自动加载，等于每个请求又把控制器全载进来。真正调用时在 dispatch。 */
    public static function add(string $method, string $pattern, $handler): void
    {
        $regex = '#^' . preg_replace('/\{([a-zA-Z_]+)\}/', '(?P<$1>[^/]+)', trim($pattern, '/')) . '$#';
        self::$routes[] = ['method' => strtoupper($method), 'regex' => $regex, 'handler' => $handler, 'pattern' => $pattern];
    }

    public static function get(string $p, $h): void { self::add('GET', $p, $h); }
    public static function post(string $p, $h): void { self::add('POST', $p, $h); }
    public static function patch(string $p, $h): void { self::add('PATCH', $p, $h); }
    public static function delete(string $p, $h): void { self::add('DELETE', $p, $h); }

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
