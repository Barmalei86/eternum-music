# Eternum Music

## Запуск (PowerShell, один раз: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned -Force`)
```
cd $HOME\Projects\eternum-music
npm install
npm run tauri dev
```
Первая сборка Rust идёт 3-10 минут.

## Установщик (exe)
Красивый стеклянный установщик в стиле приложения (PowerShell, из папки проекта):
```
npm run setup
```
Соберёт приложение, потом сам установщик и откроет папку `dist` с файлом **Eternum-Music-Installer.exe**. Его и раздавай.
Первая сборка 5-15 минут. Если приложение уже собрано через `npm run build`: `npm run setup -- --skip-app`.

Как устроено: в `setup/` лежит маленькое окно на Tauri (стекло Windows, цвета приложения), внутри него обычный установщик
из `src-tauri/target/release/bundle/nsis`, который запускается тихо. Поэтому удаление через «Приложения» и кнопка «Обновить» работают как раньше.
Оформление окна: `setup/ui/index.html`. Без цифровой подписи Windows при первом запуске покажет «Windows защитила ваш компьютер»: «Подробнее» → «Выполнить в любом случае».

## GitHub и обновления одной кнопкой
Один раз:
```
winget install --id Git.Git -e
winget install --id GitHub.cli -e
# закрой и заново открой PowerShell
git config --global user.name "ТвойНик"
git config --global user.email "твоя@почта"
gh auth login
cd $HOME\Projects\eternum-music
git init -b main
git add -A
git commit -m "Eternum Music 1.0.10"
gh repo create eternum-music --public --source . --push
npm run release -- 1.0.11
```
Каждое обновление: правишь код, добавляешь запись сверху в `ui/changelog.js`, затем `npm run release -- 1.0.12` (номер каждый раз больше).
Через 10-15 минут GitHub соберёт приложение и установщик, выложит релиз, а у всех в приложении загорится «Обновить».
Ссылка для друзей (всегда последняя версия): `https://github.com/ТвойНик/eternum-music/releases/latest/download/Eternum-Music-Installer.exe`

## Ключи (всё вписывается в ui/config.js)
1. **Supabase** (supabase.com, бесплатно): New project -> SQL Editor -> выполни `supabase/schema.sql`.
   Project Settings -> API: скопируй Project URL и anon key.
   Authentication -> Providers -> Email -> выключи "Confirm email" (иначе после регистрации надо подтверждать почту).
2. **Spotify** (developer.spotify.com/dashboard): Create app, Web API, Redirect URI: `http://127.0.0.1:43821/callback`.
   Скопируй Client ID. Нужен Premium. В Users and Access добавь свою почту.
3. **SoundCloud** (нужна подписка Artist Pro): Redirect URI тот же. Впиши Client ID и Secret.
4. **YouTube Music** (console.cloud.google.com): включи YouTube Data API v3, создай OAuth client типа "Desktop app",
   в OAuth consent screen добавь себя в Test users. Впиши Client ID и Secret.

Нужны только те сервисы, которые используешь. Остальные поля можно оставить пустыми.

## Как играет музыка
Eternum управляет Spotify (Spotify Connect): открой Spotify на ПК или телефоне, нажми трек в Eternum, и он заиграет там.
SoundCloud и YouTube Music пока импортируются (плейлисты и треки видны), воспроизведение для них следующий шаг.

## Воспроизведение
- Spotify: управляет приложением Spotify (Connect), нужен Premium.
- SoundCloud: играет встроенным плеером SoundCloud. Плейлист можно добавить по ссылке без ключей (Настройки -> SoundCloud по ссылке).
- YouTube Music: после входа через Google треки играют во встроенном плеере YouTube (появляется справа над плеером).

## Каталог на главной (без входа в сервисы)
Главная показывает подборки сразу после входа в Eternum: «В тренде» и жанры (электроника, хип-хоп, рок, поп, lo-fi, эмбиент) из Audius. Ключ не нужен.
Треки играют встроенным плеером, подборки кешируются на 6 часов.
Необязательно: бесплатный ключ Jamendo (developer.jamendo.com) впиши в `JAMENDO_CLIENT_ID` в ui/config.js, и появится ещё одна подборка.

## Поиск по всем источникам
Поле поиска ищет сразу везде, где есть доступ:
- Audius: всегда, без ключей (полные треки).
- YouTube: если вписать `YOUTUBE_API_KEY` в ui/config.js (console.cloud.google.com -> Credentials -> Create credentials -> API key, ограничить YouTube Data API v3) или подключить YouTube Music в настройках. Квота Google: около 100 поисков в день.
- Spotify и SoundCloud: после подключения в настройках.
- Jamendo: если вписать `JAMENDO_CLIENT_ID`.

## Текст песни
Кнопка «Текст» в плеере берёт тексты из LRCLIB (без ключей) и подсвечивает строки в такт, если у трека есть синхронизация.

## DJ-пульт (версия 1.4.1)

Раздел «DJ-пульт» в меню слева. Один раз выполни `supabase/mix_141.sql` в Supabase (SQL Editor -> New query -> вставь файл -> Run). Для новой установки это уже есть в `supabase/schema.sql`.
Микс сохраняется не аудиофайлом, а записью действий диджея; при прослушивании треки берутся из Audius/Jamendo. Если автор трека удалит его там, микс с ним перестанет загружаться.

## Тема «Майами»
Настройки -> Цвет приложения -> Майами.

## Слушать вместе: общая очередь (версия 1.2.2)

Гости сессии могут добавлять свои треки, ставить на паузу и пропускать. Хост остаётся главным: гости шлют ему команды, он их выполняет.
Один раз выполни `supabase/jam_122.sql` в Supabase (SQL Editor -> New query -> вставь файл -> Run). Для новой установки это уже есть в `supabase/schema.sql`.
