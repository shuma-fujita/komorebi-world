# Komorebi World

Komorebiの世界・自然環境・地図描画を担当するプロジェクト。

## 移行方針
- 移行元: shuma-fujita/komorebi main e6c7c6af063ecfae0708c80867df939dbf0e0c1e
- 既存UIと操作性を原則維持し、移行と仕様変更を分離する。
- 地形・建物・森林・太陽・月・大気・落ち影・昼夜・看板発光を維持する。
- OSM編集・OAuth・書き込みはBuilderの責務。キャラクターとゲームルールはPlayの責務。
- Engineは固定版を使用し、4分割は全プロジェクトの統合検証後。
- 公開用地図データ・純粋な地物生成の配布境界は依存調査後に決定。Builderの編集機能には依存しない。
- 専用Labは新設しない。旧リポジトリは変更しない。

現状: 移行準備中。起動画面・地図・統合動作・Pagesは未検証。

地図資材移行Actions 48508355136成功。公開地図ローダーと遠隔ロゴの描画更新をOSM編集から分離。共通時刻・照明・月・大気・軌道のRenderer接続モジュールを追加。画面・森林生成・実機は未接続。

基盤検証 Actions 48509157579 PASS。World View APIを追加: `createWorldView({canvas,environment,onStatus})` → `load({source,tileId,backend})` → `render(camera,{focus,objects})` → `dispose()`。Playがフレーム・カメラ・キャラクターを所有し、Worldが地図・照明・描画資材を所有する。森林接続・ブラウザ統合は未完了。専用Labなし。

森林の静的シーンを旧devから抽出し、World Viewの load({kind:'forest',backend}) に接続。Playが屋内表示・キャラクター・衝突を担当する。不要なBuilder UI importを削除。統合実機未確認。

統合実機で報告されたロゴ横圧縮対策: World Viewと看板生成のファサードモジュールURLを統一し、画像縦横比・登録状態を共有する。汎用画像比率・透明余白・画像配置処理のGraphics Engineへの移行はEngine4分割時に検討・実施する。現時点でEngineは変更しない。実機再確認待ち。

ミニマップ向け地物情報を生成完了時だけでなく、生成バッチごとに公開する。本家の段階表示に合わせ、完了時は正規順序の全データに置換する。実機確認待ち。

ユーザー実機: 森・松戸ミニマップPASS。Registryロゴ未表示報告に対し、旧devのメタデータ到着時の候補索引更新と新規生成バッチへの候補登録を復元。Registry取得・看板反映状況を公開ステータスに追加。公開ネットワーク上の取得成否は未確認。ロゴデータとEngineは変更しない。
