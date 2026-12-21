const path = require('path');
const fse = require('fs-extra');
const { MODES } = require('../../core/mode');
const { TARGETS } = require('../../core/target');
const { deriveBuildInfo } = require('../../core/build-info');
const { resolveBuildConfig } = require('../../config/bc-config');
const { collectProductionConfigs } = require('../../config/build-config-list');
const { resolveBuilderConfig } = require('../../config/builder-config');
const { runProductionBuild } = require('../../webpack-runner/run-build');
const { adaptIcon } = require('../../pack/icon');
const { generateShellScripts } = require('../../pack/shell');
const { applyDebPackageName } = require('../../pack/deb-package-name');
const { computeCryptoState } = require('../../pack/encrypt');
const { buildPkgAsar, stageResources, applyPkgToBuilderConfig } = require('../../pack/pkg');
const { runBuilder } = require('../../electron/resolve-electron-builder');
const { assertLoongTargetSupported } = require('../../electron/loong');
const {
    resolveBuildTargetOptions,
    buildTargets,
    computeUnpackedDir,
    toBuilderArchName,
} = require('../../electron/build-targets');
const logger = require('../../core/logger');
const { createLayout } = require('../../paths');

module.exports = {
    name: 'pack',
    description: 'app target 打包（出安装包 / 免安装目录 / 更新包）',
    target: TARGETS.APP,
    mode: MODES.PROD,
    needsBcConfig: true,
    needsBuilderConfig: true,
    resolveCliOptions: resolveBuildTargetOptions,
    options: [
        ['--platform <p>', '目标平台：win / mac / linux'],
        ['--arch <a>', '目标架构：ia32 / x64 / armv7l / arm64 / universal / loongarch64（龙芯旧世界）/ loong64（龙芯新世界，尚未支持）'],
        ['--dir', '仅产 unpacked 目录，跳过 installer 阶段'],
        ['--sign', '签名标志（透传至 cliOptions.sign 与 __BC_BUILD__.sign）'],
        ['--pkg-only', '只构建包（更新包），不构建宿主与安装包'],
    ],
    action: async (ctx) => {
        const rootDir = process.cwd();
        const distDir = path.join(rootDir, 'dist');
        const appDir = createLayout(rootDir).out.root;
        const pkgJson = require(path.resolve(rootDir, 'package.json'));
        const pkgOnly = !!ctx.cliOptions.pkgOnly;

        // 编译要几分钟，龙芯目标是否支持的检查放在最前面
        if (!pkgOnly) {
            assertLoongTargetSupported(ctx.cliOptions.arch);
        }

        // 阶段 A · 资源准备
        // 先检查配置再清空 dist/：配置有误时不丢已有产物
        const userConfig = ctx.userConfig;
        const cryptoState = computeCryptoState({ rootDir, userConfig });

        logger.info('清空 dist/（frame 约定输出目录，如有重要文件请移出）');
        fse.emptyDirSync(distDir);

        const buildInfo = deriveBuildInfo(ctx, pkgJson, cryptoState);

        let mergedBuilderConfig;
        if (!pkgOnly) {
            mergedBuilderConfig = resolveBuilderConfig(ctx, pkgJson);
            applyDebPackageName(mergedBuilderConfig, pkgJson, buildInfo);
            await adaptIcon({ rootDir, distDir, mergedBuilderConfig });
            generateShellScripts({
                rootDir,
                distDir,
                mergedBuilderConfig,
                appName: pkgJson.name,
                appInstallDir: mergedBuilderConfig.linux.installDir,
                appId: mergedBuilderConfig.appId,
            });
        }

        // 阶段 B · 代码构建
        fse.emptyDirSync(appDir);
        // --pkg-only 时 main 预设只保留 pkg 入口，且不编译 preload
        const { main, preload, renderer } = resolveBuildConfig(ctx, pkgJson, buildInfo);
        const configs = pkgOnly
            ? collectProductionConfigs({ main, renderer })
            : collectProductionConfigs({ main, preload, renderer });
        await runProductionBuild(configs, ctx);

        // ⑩ AES 加密渲染层
        if (cryptoState.encrypted) {
            const { encryptRenderer } = require('../../pack/encrypt');
            await encryptRenderer({
                appDir,
                encryptKey: cryptoState.encryptKey,
                encryptIv: cryptoState.encryptIv,
            });
            logger.info('AES 加密完成');
        }

        // ⑪ 更新包（--dir 也要产出：它同时是安装包的内置包）
        const pkgPath = await buildPkgAsar({ appDir, distDir, buildInfo });
        logger.info(`更新包 dist/${path.basename(pkgPath)} 已产出`);
        if (pkgOnly) {
            logger.success('pack --pkg-only 完成');
            return;
        }

        // ⑫ bytenode 主进程字节码
        if (userConfig.bytenode !== false) {
            const { bytenodeMain } = require('../../pack/bytenode');
            await bytenodeMain({
                rootDir,
                appDir,
                mergedBuilderConfig,
                targetPlatform: ctx.cliOptions.platform,
                // 与 Node 的 process.arch 比较：龙芯两个目标都是 loong64
                targetArch: ctx.cliOptions.arch && toBuilderArchName(ctx.cliOptions.arch),
            });
            logger.info('bytenode 字节码完成');
        }

        // 阶段 C · 安装包打包
        const target = buildTargets(ctx.cliOptions);
        // 安装包 resources/ 先整理到 dist/resources/，再整体复制
        const stageDir = stageResources({ rootDir, distDir, pkgPath });
        await runBuilder(target, {
            config: applyPkgToBuilderConfig(mergedBuilderConfig, stageDir, rootDir),
            projectDir: rootDir,
        });

        // --dir 场景校验：unpacked 目录名由 electron-builder 命名约定决定；installer 会用相同 platform/arch 现算路径
        if (ctx.cliOptions.dir) {
            const unpackedRel = path.join('dist', computeUnpackedDir(ctx.cliOptions));
            const unpackedAbs = path.join(rootDir, unpackedRel);
            if (fse.existsSync(unpackedAbs)) {
                logger.info(`unpacked 目录已产出：${unpackedRel}`);
            } else {
                logger.warn(`--dir 未在预期路径 ${unpackedRel} 找到 unpacked 目录；后续 installer 命令将无法复用本次产物`);
            }
        }

        logger.success('pack 完成');
    },
};
