// サイトのリンク設定
const sites = {
    teacher: [
        {
            name: "教員向けサイト",
            url: "/school-portal/teacher/%E6%95%99%E5%93%A1%E3%83%9E%E3%83%83%E3%83%81%E3%83%B3%E3%82%B0%E3%82%B5%E3%82%A4%E3%83%88/index.html"
        },
        {
            name: "スマモリ（教員用）",
            url: "/school-portal/sumamori-web/"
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
            url: "/school-portal/sumamori-web/"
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
