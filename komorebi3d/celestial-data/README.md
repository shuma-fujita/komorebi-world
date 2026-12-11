# 恒星カタログ（データのみ CC BY-SA 4.0）

出典: HYG Database v4.1 — David Nash / Astronexus.
https://github.com/astronexus/HYG-Database/tree/c7f7f883fe678cc7680169a50ccd7dcc49b060ce/hyg

ライセンス: https://creativecommons.org/licenses/by-sa/4.0/
変換データも CC BY-SA 4.0 で配布する。コードとは区別する。

`python scripts/build-hyg-catalog.py` で固定版のCSVから変換する。
太陽を除外し、視等級6以下を選択。赤経を時から度に変換し、座標を小数6桁に丸める。色指数の欠損はnull。J2000.0の方向を保持し、固有運動補正は未適用。元CSVのSHA-256を出力に記録する。

確認済みの固定版は5,070件。元CSV SHA-256: `d9f69fd86bbf90a4e4d52b4c5c53eacfa6dfc0bfdef85bfd94f095e0bebe4ebd`。生成済みJSONをWorldの固定コミットに配置して利用する。ゲーム起動時の外部カタログ検索は不要。現段階では既存の疑似星空を変更しない。
