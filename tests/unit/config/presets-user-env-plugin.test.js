const webpack = require('webpack');
const { userEnvPlugin, locationOf } = require('../../../src/config/presets/user-env-plugin');

describe('config/presets/user-env-plugin', () => {
    test('返回 DefinePlugin 实例', () => {
        const plugin = userEnvPlugin({ BC_ENV: 'prod' });
        expect(plugin).toBeInstanceOf(webpack.DefinePlugin);
    });

    test('仅注入 BC_ 前缀键，非 BC_ 跳过', () => {
        const plugin = userEnvPlugin({
            BC_ENV: 'prod',
            BC_API_BASE: 'https://api',
            WIN_CODE_SIGN_PWD: 'secret',
            HOME: '/home/user',
        });
        const defs = plugin.definitions;
        expect(defs['process.env.BC_ENV']).toBe('"prod"');
        expect(defs['process.env.BC_API_BASE']).toBe('"https://api"');
        expect(defs['process.env.WIN_CODE_SIGN_PWD']).toBeUndefined();
        expect(defs['process.env.HOME']).toBeUndefined();
    });

    test('env 为 undefined / 空对象时返回空 DefinePlugin', () => {
        const plugin = userEnvPlugin(undefined);
        expect(plugin.definitions).toEqual({});
    });
});

describe('config/presets/user-env-plugin locationOf', () => {
    const loc = { start: { line: 3, column: 1 }, end: { line: 3, column: 20 } };

    test('webpack 5.111 起：用 parser.getLocation 按偏移计算（节点上没有 loc）', () => {
        const parser = { getLocation: jest.fn(() => loc) };
        const node = { range: [10, 30] };
        expect(locationOf(parser, node)).toBe(loc);
        expect(parser.getLocation).toHaveBeenCalledWith(node);
    });

    test('更早的 webpack：parser 没有 getLocation 时读 node.loc', () => {
        expect(locationOf({}, { range: [0, 1], loc })).toBe(loc);
    });

    test('都取不到时为 null（不把 undefined 交给依赖的 loc）', () => {
        expect(locationOf({}, { range: [0, 1] })).toBeNull();
    });
});
