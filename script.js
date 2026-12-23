// サイトのリンク設定
const sites = {
    teacher: [
        {
            name: "教員向けサイト",
            url: "./teacher/教員マッチングサイト/"
        },
        {
             name: "きくまど",
    url: "/school-portal/parent/%E3%81%8D%E3%81%8F%E3%81%BE%E3%81%A9/index.html"
        }
    ],

    parent: [
        {
          name: "きくまど",
    url: "/school-portal/parent/%E3%81%8D%E3%81%8F%E3%81%BE%E3%81%A9/index.html"
        },
        {
            name: "不登校支援情報サイト",
            url: "https://futoukou-support.onrender.com/"
        },
        {
            name: "スマモリ（学生・保護者用）",
            url: "./sumamori-web/index.html"
        }
    ]
};

// メニュー表示
function showMenu(type) {

    const menu = document.querySelector(".menu");
    const siteMenu = document.getElementById("siteMenu");
    const menuTitle = document.getElementById("menuTitle");
    const siteLinks = document.getElementById("siteLinks");

    menu.style.display = "none";
    siteMenu.style.display = "block";

    menuTitle.textContent =
        type === "teacher"
            ? "🏫 教員用メニュー"
            : "🎓 学生・保護者用メニュー";

    siteLinks.innerHTML = "";

    sites[type].forEach(site => {

        const link = document.createElement("a");

        link.textContent = site.name;
        link.href = site.url;

        siteLinks.appendChild(link);

    });
}

// 戻るボタン
function goBack() {

    document.querySelector(".menu").style.display = "flex";
    document.getElementById("siteMenu").style.display = "none";

}
