// トップの人物情報の型（top-page「P2 刷新での変更」/ cms-integration）。値は src/data/profile.ts。

export type SocialLink = {
  /** 並び・テスト用の識別子 */
  id: 'x' | 'zenn' | 'qiita' | 'note' | 'github';
  /** サービス名。リンクの文字とアクセシブルネームに使う */
  label: string;
  /** https の絶対 URL */
  url: string;
};

export type ForYouItem = {
  /** 項目の見出し。1 要素 = 1 行 */
  lines: string[];
  /** 関連するスキルのタグ（表示順どおり） */
  tags: string[];
};

export type Profile = {
  name: { ja: string; en: string };
  /** 肩書き（Hero と About の名前の下） */
  role: string;
  /** Hero の強みの一文。1 要素 = 1 行 */
  strength: string[];
  /** For you の 3 項目（表示順どおり。番号は表示側で付ける） */
  forYou: ForYouItem[];
  about: {
    /** 屋号の読み */
    reading: string;
    /** 屋号の由来 */
    origins: { title: string; text: string }[];
    /** 経歴。1 要素 = 1 行 */
    bio: string[];
  };
  /** X / Zenn / Qiita / note / GitHub の順 */
  socials: SocialLink[];
};
