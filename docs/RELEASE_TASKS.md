# Google Play リリースタスクリスト

作成日: 2026-12-06

## 2026-12-07 再確認

詳細な再確認結果と追加タスクは [リリース再確認レポート](RELEASE_REVIEW_2026-12-07.md) を参照。以下の過去の成功記録と、今回の実行結果を区別する。

- 型チェック、アプリテスト、サーバー型チェック、サーバー 19 テストは今回も成功。
- 現環境の `release:check` は旧 `EXPO_PUBLIC_TURN_*` 設定のため失敗。アップロード鍵なしの警告もあり。
- 今回、署名済み AAB の生成・Play 配信・実機検証は行っていない。
- 本番サービスと公開ページの稼働は未確認。
- [ ] TURN 認証期限後の視聴側自動再接続と、短い TTL での更新を検証・改善する。
- [ ] 期限切れペアリング・試行履歴・レート制限データの清掃処理を用意する。
- [ ] 提出用チェックで必須設定・署名不足や静的 TURN の例外を見逃さないようにする。
- [ ] 公開ページの直書き連絡先と Google ログイン利用者の削除導線を確認する。
- [ ] ストアの画面オフ制約、Data safety、審査手順を最終確認する。

対象は FarView の Android 版を Google Play に初回公開するための作業。チェック済みの項目は完了したものだけとし、実装が存在する項目も本番環境での検証が終わるまでは未完了とする。

## 現状

- アカウント登録・ログイン、端末ペアリング、端末削除、アカウント削除は実装済み。
- 正式アプリ ID は `app.farview.mobile` に変更済み。リリース署名は debug 鍵へフォールバックせず、リポジトリ直下の `keystore.properties`（prebuild 時に `android/` へコピー）または `FARVIEW_UPLOAD_*` から読み込む。
- TURN は Worker の `/turn-credentials` が認証済みユーザーへ coturn REST 短期認証情報を発行する方式に変更済み。配布アプリに長期認証情報を埋め込まない。
- リリース版は `usesCleartextTraffic="false"`、HTTPS/WSS のみ。開発版だけ LAN 向け平文通信を許可する。
- プライバシーポリシーと Web アカウント削除ページを `site/` に作成済み（公開作業は未実施）。
- カメラの Foreground Service は未実装。初版は「Use as Camera 画面を開いている間のみ」動作する仕様とし、画面オフ・バックグラウンド継続は対象外とする。
- `npm run typecheck`、`npm test`、`npm run server:test`、`npm --prefix server run typecheck` は成功。
- ローカルで release APK/AAB をビルド済み。マージ済み Manifest は `app.farview.mobile`、`targetSdk 36`、不要権限なし、`usesCleartextTraffic="false"`。未署名（debug 鍵へフォールバックしない）ことを確認。
- 本番用 AAB の Play 配信、実機試験、本番 TURN/Supabase/Worker の実状態は未確認。

### 実装状況（チェックは本番検証後に付ける）

| 項目 | 状態 | 残作業 |
|---|---|---|
| 正式アプリ ID | 実装済み | 初回アップロード後に変更不可 |
| アップロード鍵・署名設定 | 実装済み | 鍵の作成・保管、Play App Signing 登録 |
| 署名済み AAB と内部テスト | ビルド手順あり | Play Console でアップロード・起動確認 |
| バージョン統一 | 実装済み | 各リリースで `release:check` |
| prebuild 後の設定維持 | 実装済み（ローカル確認） | CI/クリーン環境で再確認 |
| 本番/開発の接続先分離 | 実装済み | 新規インストールで本番接続を実機確認 |
| HTTPS/WSS 化 | 実装済み（Manifest 確認） | 実機で平文拒否を確認 |
| TURN 短期発行 | 実装済み | 本番 coturn と期限切れ再接続を検証 |
| 秘密情報の混入確認 | 手順あり | AAB・ログ・リポジトリを最終スキャン |
| プライバシーポリシー | ページ作成済み | GitHub Pages 等で公開 |
| 設定画面のリンク | 実装済み | 実機で遷移確認 |
| Web アカウント削除 | ページ作成済み | 公開・本番 E2E 検証 |
| アカウント削除の本番検証 | 実装済み | 関連データ削除・再接続拒否を確認 |
| Data safety | 回答案あり（`docs/STORE_LISTING.md`） | Play Console へ入力 |
| 実機ネットワーク試験 | 未実施 | `docs/TEST_PLAN.md` |
| Foreground Service | 初版対象外と決定 | ストア説明・アプリ内案内と一致確認 |
| target API / 64bit / 16KB | ローカル確認済み（targetSdk 36、64bit は 0x4000） | Play 提出 AAB で再確認 |
| release Manifest の権限 | ローカル確認済み | 提出 AAB で再確認 |
| メール認証・再設定・Google ログイン | 実装済み | 本番設定で確認 |
| 開発者向け設定の整理 | 実装済み（本番で非表示） | 実機で表示確認 |
| UI・説明文の整合 | 更新済み | 実機で文言確認 |
| サーバーテスト・型チェック | 成功 | 結果をリリース記録へ添付 |
| `docs/TEST_PLAN.md` 更新 | 更新済み | 試験結果を記入 |
| README 更新 | 更新済み | — |
| 運用準備 | `docs/OPERATIONS.md` に手順化 | 監視・アラート・バックアップを実設定 |
| ストア申請 | `docs/STORE_LISTING.md` に草案 | Play Console で入稿・審査 |

### 手動で必要な作業

- アップロード鍵の生成と保管（`docs/RELEASE_BUILD.md`）。
- Play Console のアプリ作成、Play App Signing、内部テスト、Data safety、コンテンツレーティング。
- 本番 coturn の構築と `TURN_URLS` / `TURN_SHARED_SECRET` の設定（`docs/TURN.md`）。
- `site/` の公開と `EXPO_PUBLIC_PRIVACY_URL` / `EXPO_PUBLIC_DELETE_ACCOUNT_URL` の確定。
- リリース用 `.env` から `EXPO_PUBLIC_TURN_URL` / `EXPO_PUBLIC_TURN_USERNAME` / `EXPO_PUBLIC_TURN_CREDENTIAL` を削除（`npm run release:check` が検出）。
- Supabase の本番設定（SMTP、リダイレクト URL、RLS、バックアップ）。
- 2 台の実機を使った `docs/TEST_PLAN.md` の全項目。

## P0: 公開前に対応する項目

### 公開用ビルド

- [ ] 正式な Android アプリ ID を確定する。
  - `app.farview.mobile` に決定し、`app.json` と `ios.bundleIdentifier` を更新済み。初回公開後の変更は別アプリになるため、公開前に最終確認する。
- [ ] 公開用アップロード鍵と署名設定を用意する。
  - `plugins/with-release-config.js` により release は debug 鍵へフォールバックしない。鍵は `keystore.properties` または `FARVIEW_UPLOAD_*` から読み込む。
  - 鍵とパスワードをリポジトリに含めず、安全な保管・復旧手順を用意する（`docs/RELEASE_BUILD.md`）。
- [ ] Play App Signing を設定し、署名済み AAB を生成する。
  - 完了条件: Play Console の内部テストにアップロードでき、配信されたアプリが Metro なしで起動する。
- [ ] バージョン番号と `versionCode` の更新手順を統一する。
  - `app.json`、ネイティブ設定、画面表示のバージョンが一致すること。
- [ ] Expo prebuild 後も公開用設定が維持されることを確認する。

### 通信と認証情報

- [ ] 本番の接続先と開発用設定を分離する。
  - `EXPO_PUBLIC_APP_ENV` はリリースビルドで自動的に production になり、本番は焼き込んだ Worker URL を使用して開発者向け設定を非表示にする。`.env.local` の development だけ編集可能。
  - 完了条件: 新規インストールした利用者が接続先を入力せず、登録・ペアリング・視聴できる。
- [ ] 本番通信を HTTPS/WSS に統一し、平文通信の許可を無効にする。
  - release は `android:usesCleartextTraffic="false"`、`buildWebSocketUrl` は production で http/ws を拒否する。debug のみ LAN 開発を許可する。
  - LAN 開発に必要な許可は開発用に限定する。
- [ ] TURN 認証情報を認証済みユーザーへ短期発行する方式に変更する。
  - `server/src/turn.ts` の `/turn-credentials` が coturn REST 短期認証情報を発行し、`src/webrtc/turn.ts` が取得・更新する。長期認証情報は配布アプリに埋め込まない。
  - 完了条件: 発行 API が認証を要求し、有効期限・利用制限があり、期限切れ後の再接続も成功する。
- [ ] 配布物とログに秘密情報が混入していないか確認する。
  - サービスロール鍵、署名鍵、長期 TURN 認証情報、アクセストークンなどを確認対象にする。
  - Supabase の公開 URL・公開キーと、サーバー専用の秘密情報を区別する。

### プライバシーとアカウント削除

- [ ] 公開プライバシーポリシーを作成して Web 上で公開する。
  - `site/privacy.html` に作成済み。GitHub Pages などで公開する（`site/README.md`）。
  - 映像、アカウント、端末、ペアリング、接続ログの収集・送信・保存・削除を説明する。
  - Supabase、Cloudflare、TURN の利用、保存期間、問い合わせ先を実態に合わせて記載する。
- [ ] 設定画面にプライバシーポリシーへのリンクを追加する。
  - Settings と Account にリンクを追加済み。実機で遷移を確認する。
- [ ] アプリ外からアカウント削除を申請できる Web ページと受付手順を用意する。
  - `site/delete-account.html` に作成済み。公開後に本番で E2E 検証する。
- [ ] 実装済みのアカウント削除を本番相当環境で検証する。
  - 完了条件: アカウントと関連データが削除され、既存ストリームが停止し、古い端末認証情報では再接続できない。
  - ログやバックアップに残る情報の扱いもポリシーに記載する。
- [ ] Google Play の Data safety を実際のデータフローに基づいて記入する。
  - 「クラウド録画しない」ことだけで収集なしと判断せず、各データの扱いを確認する。

### 本番用ビルドの実機検証

- [ ] Wi-Fi 同士、カメラ側 Wi-Fi・視聴側携帯回線で接続する。
- [ ] TURN 強制利用で映像が届き、診断表示でも relay を確認する。
- [ ] 圏外復帰、Wi-Fi 切り替え、サーバー再接続後に映像が復帰する。
- [ ] 視聴終了時にカメラのキャプチャが停止する。
- [ ] アプリ再起動後にログインとペアリングが維持される。
- [ ] 端末削除後に視聴が停止し、削除した端末が再接続できない。
- [ ] 権限拒否、ログイン期限切れ、接続失敗時に復旧方法が表示される。
- [ ] 長時間稼働時の発熱、電池消費、メモリ使用量、接続安定性を記録する。
  - 実施時間と許容範囲を試験前に決め、機種・OS・ネットワーク別に結果を残す。
- [ ] 30 分の視聴セッション上限に到達した際の案内と再接続を確認する。

## P1: 初版の仕様と品質を固める項目

- [ ] 画面オフ・バックグラウンド時のカメラ動作を決定する。
  - 初版は「Use as Camera 画面を開いている間のみ動作（画面は点灯保持）」と決定。Foreground Service は追加しない。
  - 完了条件: 対応範囲を実機で確認し、アプリ内案内とストア説明が一致する。
  - Foreground Service を追加する場合は、サービス種別・権限・通知・起動制限・Play 申告を確認する。
- [ ] 提出 AAB の target API が申請時点の Google Play 要件を満たすことを確認する。
  - ローカル Manifest では targetSdk 36。提出直前に Play 要件を再確認する。
- [ ] 64bit と 16KB メモリページサイズへの対応を確認する。
  - ローカル release APK で `arm64-v8a` / `x86_64` の全 `.so` が `LOAD` 0x4000、`targetSdk 36` を確認済み。32bit ABI は 4KB ページのため対象外。
  - React Native・WebRTC を含む完成した配布物を検査し、対応環境で動作確認する。
- [ ] release のマージ済み Manifest を確認し、不要な権限を除去する。
  - `blockedPermissions` と release 専用 Manifest を追加済み。ローカル確認では `CAMERA` / `INTERNET` / `ACCESS_NETWORK_STATE` / `CHANGE_NETWORK_STATE` / `MODIFY_AUDIO_SETTINGS` / `WAKE_LOCK` のみ。
  - カメラ、ストレージ、音声、開発用権限について、用途と実際の要求が一致すること。
- [ ] メール認証・パスワード再設定・Google ログインを公開版で確認する。
  - 公開用署名に対応する OAuth 設定、リダイレクト先、メール配信を確認する（`docs/OPERATIONS.md`）。
- [ ] 開発者向け接続設定や診断画面の見せ方を整理する。
  - production では接続先編集と ICE/TURN 設定を非表示にした。ログに秘密情報が含まれないことを確認する。
  - 一般利用の導線を簡潔にし、共有ログに秘密情報が含まれないことを確認する。
- [ ] UI と説明文を実装に合わせる。
  - 録画・音声を提供していると読める表現を修正済み（Settings / Account /  Welcome / ストア草案）。
  - 録画・音声など、初版で提供していない機能が利用可能と読める表現を修正する。
- [ ] サーバー側のテストと型チェックを実施し、結果を記録する。
  - `npm run server:test`（19 tests passed）と `npm --prefix server run typecheck` は成功。結果をリリース記録へ添付する。
  - `npm run server:test`
  - `npm --prefix server run typecheck`
- [ ] `docs/TEST_PLAN.md` を現行のアカウント・端末認証方式へ更新し、試験結果を残す。
  - 認証・ペアリング・TURN 短期発行・Web 削除・リリース更新のケースを追加済み。実機結果は未記入。
- [ ] README の旧共有トークン方式などの記述を現実装に合わせて更新する。
  - セキュリティ、TURN、ビルド、権限の記述を更新済み。

## P1: 運用準備

- [ ] 本番の Supabase スキーマ、RLS、Worker の設定・秘密情報が反映されていることを確認する。
  - 手順は `docs/OPERATIONS.md`。
- [ ] 接続失敗、API 障害、サーバーエラーを把握できる監視を用意する。
  - `docs/OPERATIONS.md` の監視・アラート項目を実設定する。
- [ ] TURN とクラウドの利用量上限・費用アラートを設定する。
  - `docs/TURN.md` / `docs/OPERATIONS.md`。
- [ ] ペアリング、認証、TURN 発行 API の不正利用対策とレート制限を確認する。
  - TURN は 120 回/時/アカウント、ペアリングは試行制限あり。本番で 429 を確認する。
- [ ] ログのマスキング、保存期間、閲覧権限を決める。
  - `docs/OPERATIONS.md` に方針を記載。
- [ ] データのバックアップ・復旧手順を決める。
  - `docs/OPERATIONS.md` に記載。四半期ごとの復元試験を行う。
- [ ] 問い合わせ窓口と障害対応手順を用意する。
  - `docs/OPERATIONS.md`。`support@farview.app` は監視可能な窓口に置き換える。
- [ ] 段階公開と問題発生時の配信停止・修正版公開の手順を用意する。
  - `docs/OPERATIONS.md` / `docs/STORE_LISTING.md`。

## P1: ストア申請

- [ ] 開発者アカウントの登録・本人確認など、Play Console の要求事項を完了する。
- [ ] アプリ名、短い説明、詳細説明、アイコン、スクリーンショット、フィーチャーグラフィックを用意する。
  - 草案は `docs/STORE_LISTING.md`。素材はリリースビルドから撮影する。
- [ ] 問い合わせ先とプライバシーポリシー URL・削除申請 URL を登録する。
  - 既定値は `https://zirosas.github.io/farview/privacy.html` と `.../delete-account.html`。公開後に確定する。
- [ ] 対象ユーザー、コンテンツレーティング、広告の有無などの申告を完了する。
  - Data safety の回答案は `docs/STORE_LISTING.md`。
- [ ] 審査員向けのアカウントと、2 台を使うペアリング・視聴手順を用意する。
  - `docs/STORE_LISTING.md` に手順案を記載。
  - メール認証やカメラ側承認を含め、審査で主要機能を確認できる手順にする。
- [ ] 内部テストで Play 配信版のインストールと更新を確認する。
- [ ] 開発者アカウントにクローズドテスト要件が適用されるか確認する。
  - 対象の個人アカウントでは、12 人以上が 14 日間連続で参加するテストが必要。
  - 適用される場合はテスター募集、実施、フィードバック対応、製品版アクセス申請を行う。
- [ ] Play Console の警告、事前公開レポート、クラッシュ・ANR を確認して対処する。

## P2: 初回公開の必須範囲から外せる機能

録画、プッシュ通知、AI 検知、家族共有、複数視聴者対応は、初版の必須機能には含めない。追加する場合はプライバシー申告、保存費用、権限、試験範囲を改めて見直す。iOS はビルドと実機動作が未検証のため、別のリリース計画で扱う。

## 推奨する実施順序

1. 正式アプリ ID と画面オフ時の対応範囲を決める。
2. 署名、AAB、本番通信、TURN 認証情報の発行方式を整える。
3. プライバシーポリシーと削除申請導線を用意する。
4. 本番相当環境と配布ビルドで実機試験を行う。
5. 内部テスト・必要なクローズドテストを実施する。
6. ストア素材・申告・運用準備を完了し、段階公開する。

## 公開判断の条件

- [ ] P0 がすべて完了している。
- [ ] P1 が完了しているか、適用外とする根拠が記録されている。
- [ ] 未解決の問題と利用上の制限が記録され、公開範囲と説明に反映されている。
- [ ] 試験したものと同じ AAB・本番設定で公開する。

## 参考資料

Google Play の要件は変更されるため、申請直前に再確認する。

- [Google Play ユーザーデータポリシー](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en)
- [アカウント削除要件](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en)
- [新しい個人開発者アカウントのテスト要件](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)
- [target API 要件](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en)
- [16KB ページサイズ対応](https://developer.android.com/guide/practices/page-sizes)
- [既存の試験計画](TEST_PLAN.md)
