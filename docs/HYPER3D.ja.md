# Hyper3D とローカル GLB を単色緑で確認する

[简体中文](HYPER3D.md) · [English](HYPER3D.en.md) · **日本語** · [Français](HYPER3D.fr.md)

Hyper3D の Web サイト、CLI、MCP、ほかのツールから保存した GLB を同じ `import` で読み込めます。ネット接続は開発機で明示的に有効にした API コマンドだけが使用します。通常のインストール、テスト、サンプル、グラスには Hyper3D のアカウント、SDK、キーは不要です。

オフライン取り込みに `--renderer auto --pack` を追加します。`mesh.json` の `ink`、`aiui.readback` と、動作選択時は `motion-aiui.readback` を確認します。不透明モデルはネイティブで回転と選択した骨格アニメーションを再生できます。マスク素材には `--renderer wasm` を指定します。 [移行表](NATIVE-INK.ja.md)

**Honey · MASK**  `npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb ../honey-compat --preset character --renderer wasm --clip 0`

## オフラインで回転表示する

`tools/glb/hyper3d/` を含むソースのルートから Node.js 22 または 24 で実行します。v0.21.0 の配布アーカイブにはこのツールは含まれていません。既存の GLB ツール用の依存パッケージを準備してください。npm キャッシュがそろっていればインストール時に `--offline` を追加できます。

入力には通常のファイルを直接指定し、シンボリックリンクは避けてください。非公開のモデルとプレビューはリポジトリの外に保存します。タスクの送信時も再開時も、控えは Git の作業ツリーの外に置いてください。

```sh
npm ci --ignore-scripts --prefix tools/glb
npm run hyper3d -- --help
npm run hyper3d -- sample surveyor.glb
npm run hyper3d -- import surveyor.glb robot --preset prop
```

`robot/preview.html` を直接開きます。10 秒で 1 回転し、一時停止とスライダー操作ができます。視差効果を減らす設定では Play を押します。下図は[自作の MIT サンプル](../tools/glb/hyper3d/sample.mjs)です。三角形 268 枚、頂点 504 個の探査ロボットを Mono3D で描画しました。

![探査ロボットを 22.5 度回転した様子](images/hyper3d-surveyor.png)

入力ファイルはそのまま残ります。毎回、新しい出力先を指定してください。`mesh.json` でバイト数、SHA-256、変換前の範囲と倍率、輝度、実際の三角形数、16 方向の発光画素数、警告を確認できます。`poster.png` は発光画素数が最も多い向きです。

| `--preset` | ローカル目標 | Rodin `quality_override` | PolyGen `face_count` の既定値 |
| --- | ---: | ---: | ---: |
| `prop` 小物、既定 | 300 | 500 | 300 |
| `character` 軽量キャラクター | 750 | 750 | 750 |
| `coach` コーチ | 1200 | 1200 | 1200 |

各ノードのインスタンスと面積ゼロの面も数えます。目標を超えると実数を表示して停止します。モデリングツールで削減するか、別途 PolyGen を選ぶか、確認用に `--allow-over` を追加してください。自動で削減やアップロードはしません。上限は三角形 10,000 枚、頂点 65,536 個です。

## スキンとモーションを確認する

```sh
npm run bake:glb -- examples/characters/monkey-v3/Honey.glb --list
npm run hyper3d -- import examples/characters/monkey-v3/Honey.glb honey --preset character --clip 0
npm run hyper3d -- import examples/characters/misa-360/Misa.glb misa --preset coach --clip 0
```

スキンまたはアニメーションがあるときは、既定のポーズだけを見る `--rest` か、0 から始まる `--clip N` を選びます。リグだけでは動きません。`preview.html` と `aiui/` は常に既定のポーズを回転させます。

`--clip` は `motion.html`、`motion.png`、`motion.m3s`、`motion-aiui/` も作ります。[既存のベイカー](../tools/glb/scene.mjs)が移動、回転、拡大縮小と頂点ごとに 4 つのウェイトを処理します。固定視点で 24 fps、2 フレーム以上、30 秒以内です。画面に変化のないクリップは拒否します。再生中の視点変更や `misa28` への自動リターゲットには対応していません。

- 単一シーンの GLB 2.0 に BIN を 1 つ内蔵し、全体 64 MiB、JSON 8 MiB 以内に収めます。三角形のみで、インデックスは省略または符号なし 8、16、32 ビットです。外部ファイルを埋め込み、インスタンスを展開し、Draco、meshopt、KTX2 は事前に解凍します。スパースアクセサーとモーフターゲットは対象外です。モーフには別途 `bake:glb` を試せます。
- `mesh.bin` は右手系の Y 軸上向きでワールド変換と鏡映時の頂点順を反映し、使用頂点の中心を原点にして最長辺を 1 にします。先頭 `vertices × 16` バイトはリトルエンディアンの Float32 で XYZ と緑の輝度、続いて `faces × 3` 個の Uint16 インデックスです。[回転描画](../examples/glb-preview/turntable.js)は材質と頂点色から輝度を求め、面積で重み付けした法線で照明を計算します。
- メッシュは不透明な頂点輝度のみです。基本色テクスチャや透明部分がある場合は回転を `orbit.m3s`（16 fps）に焼き込みます。UV0、内蔵 PNG/JPEG 8 枚まで、各 16 MP 以内です。透明度はしきい値で判定し、完全な PBR、繰り返し貼り付け、半透明合成は再現しません。各シーケンスは 16 MiB 以内です。

## Ink プロジェクトを再構築する

`robot/aiui/` がルートです。`.aix/agent-id` と `agent.json` は一緒に保持します。新規インポートごとに別の ID を作成します。モーションは `motion-aiui/` を指定します。最後の 2 行には公式 AIX CLI 1.0.0 と未使用の出力名が必要です。

```sh
npm run test:hyper3d
node tools/offline-smoke.mjs robot/preview.html honey/motion.html
node skills/aiui-mono3d/scripts/check-page.mjs robot/aiui/pages/index/index.ink stage
aix check robot/aiui --format json
aix pack robot/aiui -o robot.aix
```

対象は Ink `>=0.20.0` です。オフラインのブラウザー、模擬 Canvas、パッケージの検査だけでは実機表示、速度、消費電力は判断できません。API のテストは模擬応答を使用します。

## 任意の API v2

以下は機密情報を伏せたプレビューです。アップロード対象のファイルは読みません。`--silent` は npm の引数表示を抑えます。シェルの履歴には入力内容が残るため、キーや署名付き URL を貼り付けないでください。

```sh
npm --silent run hyper3d -- generate --prompt "small survey robot" --preset prop
npm --silent run hyper3d -- generate --image front.png --image side.jpg --preset character --tier Gen-2.5-Low
npm --silent run hyper3d -- polygen --model surveyor.glb --faces 300
npm --silent run hyper3d -- rig --model person.glb --preset coach --animation human_000017
```

- [権限](https://docs.hyper3d.ai/zh/get-started/quick-start)と [Gen-2.5](https://docs.hyper3d.ai/zh/api-specification/rodin-gen2-5)。既定で `Gen-2.5-Extreme-Low` を明示します。Basic は `Gen-2.5-Low` も利用でき、ほかの tier は Full が必要です。プロンプトは 1024 文字まで、画像は PNG/JPEG/WebP を 1～5 枚指定できます。形状は `Raw` の三角形、`glb`、新規テクスチャなしです。
- [PolyGen](https://docs.hyper3d.ai/zh/api-specification/polygen) は Full が必要で、`--faces` は 200～10000 です。`--model`（GLB、テクスチャ転送なし）、`--asset UUID`（完了した Gen-2/2.5）、文章、画像から選びます。アップロードが元の結果はダウンロードして `--model` で再利用します。
- [リギング](https://docs.hyper3d.ai/zh/api-specification/rigging)は Basic または Full で利用できます。`rig` は `human` と `core` を使用し、GLB か所有する Rodin タスクを指定します。互換性のある `human_…` プリセットを 1 つ指定できます。省略時はリグのみです。ほかの骨格や既存モーションは公式ツールで処理してから GLB を取り込みます。独自モーションは事前に骨格に合わせてください。
- アップロードと課金に同意した場合だけ、開発機の環境変数 `RODIN_API_KEY` を安全に設定し、選んだ 1 件に `--online --confirm-charge --job "$HOME/one.rodin-job.json"` を追加します。合計 64 MiB 以内です。毎回 Git 管理外の新しいファイルを指定します。購読キーを含む 0600 の控えは共有しないでください。自動再送はありません。失敗して空のファイルが残ったら、再送前に管理画面で受付状況を確認します。

既存の控えか、元の v2 のトップレベル `uuid` と `jobs.subscription_key` を含む非公開 JSON を使います。`jobs.uuids` があれば残し、API キーや URL は含めません。次のコマンドは `--online` を付けた場合だけ通信します。

```sh
npm --silent run hyper3d -- status --job "$HOME/one.rodin-job.json" --online
npm --silent run hyper3d -- download --job "$HOME/one.rodin-job.json" --online --out received --timeout 300
```

[状態確認](https://docs.hyper3d.ai/zh/api-specification/check-status)は 5 秒後からです。`status` は 1 回、`download` は間隔を延ばし `Retry-After` を守って照会します。失敗、空や不明の状態、HTTP 201 を含む[エラー応答](https://docs.hyper3d.ai/zh/api-specification/errors)で停止します。全件 Done 後、トップレベルの UUID で[取得](https://docs.hyper3d.ai/zh/api-specification/download-results)します。タイムアウト時は同じ控えで再開します。複数の GLB から選ぶ場合は `--file NAME.glb` を使います。

既定では Hyper3D の HTTPS ドメインとそのサブドメインのみ許可します。`--cdn-host` は `amazonaws.com`、`cloudfront.net`、`aliyuncs.com` 配下の信頼できる完全なホスト名を指定します。リダイレクトを拒否し、ファイルには Bearer を送信しません。ほかの配信元は公式サイトから取得します。`received/source.glb` を保存し `received/preview/` を作成します。目標超過やクリップ未選択の場合は、保存した原本を `import` し直せます。

## 公式ツールを使う場合

[公式 CLI](https://docs.hyper3d.ai/zh/get-started/use-cli) では `hyper3d auth status` で確認します。課金に同意してから `hyper3d generate --prompt "small robot" --format glb` を実行し、`hyper3d poll "$ID" --timeout 300` と `hyper3d result "$ID"` で取得します。署名付き URL は非公開です。公式の生成 ID と本ツールの控えは別々に扱います。

認証済みの [HTTP MCP](https://docs.hyper3d.ai/zh/get-started/use-mcp) なら、まず `rodin_list_animation_presets` で確認してください。有料操作は別途承認し、送信は 1 回だけ、同じ ID で照会し GLB を保存するよう依頼します。Mono3D は MCP を設定しません。どちらも `npm run hyper3d -- import model.glb my-view --preset character` に必要な `--rest` または `--clip 0` を追加して取り込みます。アップロードと再配布の権利は事前に確認してください。
