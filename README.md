# 细胞自动机乐队

## 本地启动

```sh
npm ci
npm run dev
```

## 构建

```sh
npm run typecheck
npm run build
npm run preview
```

## 接缝舞台

规则编辑里的边界新增「接缝粘接（扭转舞台）」：把四边拆成边段，等长的边段可反向或同向粘接，
得到 Klein 瓶、射影平面等扭转舞台。角落与交界处的邻域分歧会在确认前标出，
不会由遍历先后决定邻居；「建议可确认组合」按给定边段、禁止配对与锁定方向求解，
尽量保留已指定的邻格。确认后演化、画笔跨缝预览与录制共用同一舞台；
不可定向舞台会给出翻转左右的回路证人，方向标记与按舞台横坐标计算的声像可分别核对。
旧的环绕相接与围墙边界行为不变，旧演出文件照常打开。

```sh
npm run verify:stage
```

## Docker

```sh
docker compose up --build
```

打开 http://localhost:8047 。
