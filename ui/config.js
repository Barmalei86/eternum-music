// Ключи и настройки. Подробности в README.md
window.CFG = {
  SUPABASE_URL: "https://jqeftqdozkihftuchzza.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_PUjwnN8Ya1Brh_uGZqS-ZQ_c5tseJp0",
  // Репозиторий GitHub с релизами для кнопки «Обновить», вида "ТвойНик/eternum-music" (репозиторий должен быть публичным)
  UPDATE_REPO: "Barmalei86/eternum-music",
  // Необязательно: токен Genius (genius.com/api-clients -> New API Client -> Generate Access Token). Делает поиск текстов стабильнее
  GENIUS_TOKEN: "",
  // Необязательно: бесплатный ключ Jamendo (developer.jamendo.com), добавляет ещё один источник треков
  JAMENDO_CLIENT_ID: "",
  // Необязательно: ключ Giphy (developers.giphy.com -> Create an App -> API). Тогда часть котиков на экране «Текст» будет случайной гифкой с Giphy. Свои гифки лежат в ui/cats/
  GIPHY_KEY: ""
};
