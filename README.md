[![GitHub stars](https://img.shields.io/github/stars/HiToysmaker/fontplayer?style=for-the-badge&color=4A90D9)](https://github.com/HiToysMaker/fontplayer/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/HiToysmaker/fontplayer?style=for-the-badge&color=4A90D9)](https://github.com/HiToysMaker/fontplayer/forks)
![Gitee stars](https://gitee.com/toysmaker/fontplayer/badge/star.svg?theme=white)
![Gitee forks](https://gitee.com/toysmaker/fontplayer/badge/fork.svg?theme=white)

![GitHub release](https://img.shields.io/github/v/release/HiToysmaker/fontplayer?style=for-the-badge&color=4A90D9)
![GitHub downloads](https://img.shields.io/github/downloads/HiToysmaker/fontplayer/total?style=for-the-badge&color=4A90D9)
![GitHub last commit](https://img.shields.io/github/last-commit/HiToysmaker/fontplayer?style=for-the-badge&color=4A90D9)

![Vue](https://img.shields.io/badge/Vue-3-4FC08D?style=for-the-badge&logo=vuedotjs&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri-2-24C8D8?style=for-the-badge&logo=tauri&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)

[![官网](https://img.shields.io/badge/官网-font--player.com-4A90D9?style=for-the-badge)](https://www.font-player.com)
[![在线体验](https://img.shields.io/badge/在线体验-online_demo-FF7139?style=for-the-badge)](https://www.font-player.com/online-demo/)
[![GitHub](https://img.shields.io/badge/GitHub-仓库-181717?style=for-the-badge&logo=github&logoColor=white)](https://github.com/HiToysMaker/fontplayer)
[![Gitee](https://img.shields.io/badge/Gitee-仓库-C71D23?style=for-the-badge&logo=gitee&logoColor=white)](https://gitee.com/toysmaker/fontplayer)

# 字玩FontPlayer
一款开源的字体设计工具。

使用Vue3 + Tauri2开发，支持Web端、MacOS和Windows平台。

官网：https://www.font-player.com

桌面版下载：

gitee release: https://gitee.com/toysmaker/fontplayer/releases

github release: https://github.com/HiToysMaker/fontplayer/releases

桌面版包含：
- Windows: fontplayer_${version}_x64-setup.exe
- MacOS Intel芯片：fontplayer_${version}_x64.dmg
- MacOS Apple芯片：fontplayer_${version}_aarch64.dmg

### 部署步骤
#### 运行程序
首先安装依赖：
```
npm run install
```
运行程序：
```
npm run dev
```

#### 运行Tauri应用
开发环境下测试：
```
npx tauri dev
```

Tauri应用打包：
```
npx tauri build
```

### 什么是字玩？
字玩是一款用于生成个人字库（或图标字库）的开源创意工具。

使用字玩，您可以通过钢笔工具等图形编辑工具绘制字形，然后导出OTF字体文件。

同时，字玩支持从图片中导入字形，也支持自定义字形组件功能，并提供了可编程脚本模块。

字玩致力于探索以参数化、脚本化的方式设计中文字库，帮助用户高效设计个性化字体。

使用字玩，您可以：
  1. 使用钢笔工具、基础形状工具绘制字体
  2. 使用布尔运算、网格变形、度量调整、效果滤镜、Opentype字段设置等工具进行字体与图标设计
  2. 使用字玩的内置模板，通过可视化拖拽笔画骨架的方式快速组装、调整字形，并基于骨架快速替换不同笔画风格
  3. 通过脚本功能，使用字玩API绘制任意您自己设计的可调参笔画或字形组件
  4. 允许用户上传手绘笔画形状，通过骨架绑定的方式绑定现有笔画骨架。
  5. 通过轻量AI小模型，随机生成笔画或字符
  6. 为字体或图标添加动效与基于Lottie的微交互
  7. 使用自己设计的字体与图标快速制作壁纸、logo或头像

### 联系作者

<div align="center">
  <table>
    <tr>
      <td align="center"><img src="docs/images/小红书_玩具工匠.jpeg" alt="小红书" width="200"/><br/>小红书</td>
      <td align="center"><img src="docs/images/微信_玩具工匠.jpeg" alt="微信" width="200"/><br/>微信</td>
    </tr>
  </table>
</div>

### 致谢
1. opentypes.js: https://github.com/opentypejs/opentype.js
字玩中字体文件解析生成模块参考了opentype.js的设计，并使用了部分代码

2. fitCurves: https://github.com/volkerp/fitCurves
字玩中拟合贝塞尔曲线模块参照了这个开源项目，改写为ts版

3. 字玩中图像处理部分使用了opencv.js，源码放在lib文件夹下，未做修改，拷贝自opencv官网：https://docs.opencv.org/4.5.0/opencv.js
注：opencv项目使用Apache-2.0 license协议，协议副本包含在lib文件夹中。感谢opencv的开源：https://github.com/opencv/opencv

4. 思源黑体：字玩v0.5.0以前的旧版本，默认黑体模板在结构上参考思源黑体。思源黑体开源地址：https://github.com/adobe-fonts/source-han-sans

5. 内置的AI功能训练数据使用了Chinese Calligraphy Dataset开源数据：https://github.com/zhuojg/chinese-calligraphy-dataset

6. 内置的读音释义功能基于makemeahanzi开源数据整合翻译：https://github.com/skishore/makemeahanzi