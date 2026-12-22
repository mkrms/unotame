// トップの人物情報（top-page「P2 刷新での変更」/ cms-integration「5. トップの KV…の持ち方」案 R）。
// 文言はプレーンテキスト（HTML を含めない）。ページからは src/lib/profile.ts の getProfile() 経由で読む。
// "アナタ" は曲がった引用符 “ ” にそろえる（top-page R-7）。
import type { Profile } from '../lib/domain/profile';

export const profile = {
  name: { ja: '新山 慶介', en: 'Niiyama Keisuke' },
  role: 'Technical Director',
  strength: [
    '営業・ディレクション・制作のあいだに立ち、',
    '“アナタ”との対話と業界の知識から、',
    '本当に必要な仕組みを設計し、カタチにします。',
  ],
  // タグは P1 の KV のスキル 9 個を振り分けたもの（D-015）
  forYou: [
    {
      lines: ['“アナタ”のビジネスを', 'もっと多くの人に。'],
      tags: ['サイトコーディング', 'Webライティング', '広告運用'],
    },
    {
      lines: ['“アナタ”の考えが', 'すぐにカタチにできるように。'],
      tags: ['フロントエンド構築', 'バックエンド構築', 'API構築', 'システム設計'],
    },
    {
      lines: ['“アナタ”の笑顔が', 'ずっと続くように。'],
      tags: ['ディレクション', 'WordPress構築'],
    },
  ],
  about: {
    reading: 'ウノテイム',
    origins: [
      { title: 'U のため', text: '“アナタ”のために。' },
      { title: 'U NO TAME', text: '縛られない。肩書きや領域にとらわれず、つなぎ、つくる。' },
    ],
    bio: [
      '2021年よりWeb系フリーランスとして活動。',
      '2023年にWebディレクターとして制作会社へ就職。',
      // 最新の経歴文を受け取ったら差し替える（top-page T-1）。それまでは現行の文
      '2024年現在、会社員 兼 フリーランスとしてIT全般の業務に従事。',
    ],
  },
  socials: [
    { id: 'x', label: 'X', url: 'https://x.com/niiyamakeisuke/' },
    { id: 'zenn', label: 'Zenn', url: 'https://zenn.dev/niiyama_k' },
    { id: 'qiita', label: 'Qiita', url: 'https://qiita.com/unotame/' },
    { id: 'note', label: 'note', url: 'https://note.com/unotame/' },
    { id: 'github', label: 'GitHub', url: 'https://github.com/mkrms' },
  ],
} satisfies Profile;
