const languages = ["en", "vi", "zh", "ja", "ko"];
const phrases: Record<string, string[]> = {
  Gallery: ["Thư viện", "图库", "ギャラリー", "갤러리"],
  Downloads: ["Tải xuống", "下载", "ダウンロード", "다운로드"],
  Studio: ["Công cụ", "工具", "ツール", "도구"],
  "Gallery · Downloads · Studio": [
    "Thư viện · Tải xuống · Công cụ",
    "图库 · 下载 · 工具",
    "ギャラリー · 保存 · ツール",
    "갤러리 · 다운로드 · 도구",
  ],
  "Pick media": ["Chọn media", "选择媒体", "メディアを選択", "미디어 선택"],
  "Select any photo or video directly on the page.": [
    "Chọn ảnh hoặc video ngay trên trang.",
    "直接在网页上选择图片或视频。",
    "ページ上の画像や動画を選択します。",
    "페이지에서 사진이나 동영상을 선택하세요.",
  ],
  "Quick shortcut": ["Phím tắt", "快捷键", "ショートカット", "단축키"],
  "Tap Ctrl twice anywhere to toggle Pick mode.": [
    "Nhấn Ctrl hai lần để bật hoặc tắt chế độ chọn.",
    "按两次 Ctrl 切换选择模式。",
    "Ctrl を2回押すと選択モードを切り替えます。",
    "Ctrl을 두 번 눌러 선택 모드를 전환하세요.",
  ],
  "File name": ["Tên tệp", "文件名", "ファイル名", "파일 이름"],
  "Smart folder · Site / Author / Date": [
    "Thư mục · Web / Tác giả / Ngày",
    "文件夹 · 网站 / 作者 / 日期",
    "フォルダー · サイト / 作者 / 日付",
    "폴더 · 사이트 / 작성자 / 날짜",
  ],
  "Default (title only)": [
    "Mặc định (tiêu đề)",
    "默认（标题）",
    "既定（タイトル）",
    "기본 (제목)",
  ],
  "Platform · Author · Date · Title": [
    "Nền tảng · Tác giả · Ngày · Tiêu đề",
    "平台 · 作者 · 日期 · 标题",
    "サイト · 作者 · 日付 · タイトル",
    "사이트 · 작성자 · 날짜 · 제목",
  ],
  Refresh: ["Làm mới", "刷新", "更新", "새로고침"],
  "All media": ["Mọi loại", "所有媒体", "すべて", "전체"],
  Video: ["Video", "视频", "動画", "동영상"],
  Image: ["Ảnh", "图片", "画像", "이미지"],
  Audio: ["Âm thanh", "音频", "音声", "오디오"],
  "Min width (px)": [
    "Rộng tối thiểu (px)",
    "最小宽度 (px)",
    "最小幅 (px)",
    "최소 너비 (px)",
  ],
  "Min size (MB)": [
    "Tối thiểu (MB)",
    "最小大小 (MB)",
    "最小容量 (MB)",
    "최소 크기 (MB)",
  ],
  "Format (jpg, mp4)": [
    "Định dạng (jpg, mp4)",
    "格式 (jpg, mp4)",
    "形式 (jpg, mp4)",
    "형식 (jpg, mp4)",
  ],
  "Check sizes": ["Đo dung lượng", "检查大小", "容量を確認", "크기 확인"],
  "Load preview": ["Tải ảnh xem trước", "加载预览", "プレビューを読み込む", "미리보기 불러오기"],
  "Select visible": [
    "Chọn đang hiện",
    "选择可见项",
    "表示中を選択",
    "표시 항목 선택",
  ],
  Download: ["Tải về", "下载", "保存", "다운로드"],
  "Download history": [
    "Lịch sử tải",
    "下载历史",
    "ダウンロード履歴",
    "다운로드 기록",
  ],
  Pause: ["Tạm dừng", "暂停", "一時停止", "일시 중지"],
  Resume: ["Tiếp tục", "继续", "再開", "계속"],
  Retry: ["Thử lại", "重试", "再試行", "다시 시도"],
  Cancel: ["Hủy", "取消", "キャンセル", "취소"],
  Show: ["Mở thư mục", "显示文件", "フォルダーを開く", "폴더 열기"],
  Clear: ["Xóa", "清空", "消去", "지우기"],
  "Start (s)": ["Bắt đầu (giây)", "开始 (秒)", "開始 (秒)", "시작 (초)"],
  "End (s)": ["Kết thúc (giây)", "结束 (秒)", "終了 (秒)", "종료 (초)"],
  Export: ["Xuất tệp", "导出", "書き出し", "내보내기"],
  "No matching direct media": [
    "Không tìm thấy media trực tiếp phù hợp",
    "未找到匹配的媒体",
    "該当するメディアなし",
    "일치하는 미디어 없음",
  ],
  "No downloads yet": [
    "Chưa có lượt tải",
    "暂无下载",
    "履歴はありません",
    "다운로드 기록 없음",
  ],
  "Previously downloaded. Continue?": [
    "Đã tải trước đây. Tiếp tục?",
    "已下载过，继续吗？",
    "ダウンロード済みです。続行しますか？",
    "이미 다운로드했습니다. 계속할까요?",
  ],
};

let column = -1;
export function translate(text: string) {
  return phrases[text]?.[column] ?? text;
}

export async function localize(root: HTMLElement, menu: HTMLSelectElement) {
  const { language } = await chrome.storage.local.get("language");
  const selected =
    typeof language === "string"
      ? language
      : chrome.i18n.getUILanguage().split("-")[0];
  const index = Math.max(0, languages.indexOf(selected));
  column = index - 1;
  document.documentElement.lang = languages[index];
  ["English", "Tiếng Việt", "中文", "日本語", "한국어"].forEach((label, i) =>
    menu.add(new Option(label, languages[i])),
  );
  menu.selectedIndex = index;
  menu.onchange = async () => {
    await chrome.storage.local.set({ language: menu.value });
    location.reload();
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.textContent?.trim();
    if (text && !node.parentElement?.closest("article,#jobs"))
      node.textContent = node.textContent!.replace(text, translate(text));
  }
  root
    .querySelectorAll("input[placeholder]")
    .forEach((input) =>
      input.setAttribute(
        "placeholder",
        translate(input.getAttribute("placeholder")!),
      ),
    );
}
