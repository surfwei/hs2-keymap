#!/usr/bin/env node
/**
 * 将 package.json 的每个运行依赖打包成 lib/ 下的 CommonJS 文件。
 * 先用 `pnpm add <包名>` 安装依赖，再运行 `pnpm run bundle`。
 * 在 init.js 中用 `require('./lib/<包名>')` 加载产物。
 * 打包时由 npx 下载 esbuild；依赖 Node 或浏览器专用 API 的库即使能打包，也不一定能在 Hammerspoon 中运行。
 */

'use strict';

/** 同步执行依赖打包命令。 */
const { execFileSync } = require('child_process');
/** 读取依赖声明并创建产物目录。 */
const fs   = require('fs');
/** 拼接当前配置目录下的路径。 */
const path = require('path');

/** 当前配置的依赖清单路径。 */
const pkgPath = path.join(__dirname, 'package.json');
/** 解析后的依赖清单。 */
const pkg     = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
/** 需要打包的运行依赖名称。 */
const deps    = Object.keys(pkg.dependencies || {});

if (deps.length === 0) {
    console.log('No dependencies to bundle.');
    console.log('Run `pnpm add <package>` first, then `pnpm run bundle`.');
    process.exit(0);
}

/** 存放 Hammerspoon 可加载的打包产物。 */
const libDir = path.join(__dirname, 'lib');
if (!fs.existsSync(libDir)) {
    fs.mkdirSync(libDir);
}

/** 已失败的打包次数；任一依赖失败时以非零状态退出。 */
let errors = 0;

/** 逐一打包声明的依赖，单个失败不影响剩余依赖。 */
for (const dep of deps) {
    /** 将作用域包名平铺为单个文件名，如 @scope/pkg → scope-pkg。 */
    const safeName = dep.replace(/^@/, '').replace(/\//g, '-');
    /** 当前依赖的 CommonJS 输出路径。 */
    const outfile  = path.join(libDir, safeName + '.js');

    console.log(`Bundling ${dep} → lib/${safeName}.js ...`);
    try {
        execFileSync('npx', [
            '--yes',
            'esbuild',
            dep,
            '--bundle',
            '--platform=neutral',
            '--format=cjs',
            `--outfile=${outfile}`,
        ], { stdio: 'inherit' });
        console.log(`  ✓ ${dep}`);
    } catch (_) {
        console.error(`  ✗ ${dep} failed to bundle`);
        errors++;
    }
}

if (errors === 0) {
    console.log(`\nDone. Load packages in Hammerspoon with require('./lib/<name>').`);
} else {
    console.error(`\n${errors} package(s) failed. See output above for details.`);
    process.exit(1);
}
