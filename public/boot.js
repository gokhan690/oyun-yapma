;(function () {
  // İlk boyamadan ÖNCE kayıtlı temayı uygula (themeApply.ts bunu 'ii_active_theme' anahtarına yansıtır):
  // koyu tema kayıtlıyken yükleme ekranı açık temayla yanıp sönmesin.
  try {
    var savedTheme = localStorage.getItem('ii_active_theme')
    if (savedTheme && /^(dark|gold|night|neon|beach|red|galactic)$/.test(savedTheme)) {
      var root = document.documentElement
      root.classList.remove('theme-light')
      root.classList.add('theme-' + savedTheme)
    }
    // COMFORT-08: kayıtlı/yansıtılmış tema YOKSA (ilk açılış) işletim sistemi koyu temadaysa ilk boyamadan önce koyu başla.
    // Oyuncunun kendi seçtiği tema (ayna anahtarı) asla ezilmez; kalıcı yazım main.ts'te motorun kendi ayarlayıcısıyla yapılır.
    if (!savedTheme && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      var r2 = document.documentElement
      r2.classList.remove('theme-light')
      r2.classList.add('theme-dark')
    }
  } catch (e) { /* gizli mod: açık tema kalır */ }

  var BOOT_MS = 18000
  var booted = false

  // Boot guard çalışır i18n bundle yüklenmeden ÖNCE — bu yüzden i18n.t() yok.
  // Dil tercihi localStorage['baron_lang'] içinden okunur; yoksa tr'ye düşülür.
  var BOOT_I18N = {
    tr: {
      reload: 'Sayfayı yenile',
      retry: 'Yeniden dene',
      resetOpen: 'Kaydı sıfırla…',
      resetWarn: 'Kayıtlı ilerlemen kalıcı olarak silinir ve geri alınamaz. Geçici bir ağ sorunuysa önce "Yeniden dene"yi kullan.',
      resetCancel: 'Vazgeç',
      resetConfirm: 'Evet, kaydı sil',
      errBoot: 'Oyun başlatılırken bir hata oluştu. Yeniden dene; sorun sürerse birkaç dakika sonra tekrar aç.',
      errUnexpected: 'Oyun başlatılırken beklenmeyen bir hata oluştu. Yeniden dene; sorun sürerse birkaç dakika sonra tekrar aç.',
      errTimeout: 'Yükleme çok uzun sürdü. Bağlantını kontrol edip yeniden dene.',
      errFiles: 'Oyun dosyaları yüklenemedi. Ctrl+F5 ile sert yenileme yap veya önbelleği temizle.',
    },
    en: {
      reload: 'Reload page',
      retry: 'Try again',
      resetOpen: 'Reset save…',
      resetWarn: 'Your saved progress will be permanently deleted and cannot be recovered. If this is a temporary network problem, use "Try again" first.',
      resetCancel: 'Cancel',
      resetConfirm: 'Yes, delete save',
      errBoot: 'An error occurred while starting the game. Try again; if it keeps happening, reopen the game in a few minutes.',
      errUnexpected: 'Unexpected error while starting the game. Try again; if it keeps happening, reopen the game in a few minutes.',
      errTimeout: 'Loading took too long. Check your connection and try again.',
      errFiles: 'Game files failed to load. Do a hard refresh with Ctrl+F5 or clear your cache.',
    },
    de: {
      reload: 'Seite neu laden',
      retry: 'Erneut versuchen',
      resetOpen: 'Spielstand zurücksetzen…',
      resetWarn: 'Dein gespeicherter Fortschritt wird dauerhaft gelöscht und kann nicht wiederhergestellt werden. Bei einem vorübergehenden Netzwerkproblem nutze zuerst „Erneut versuchen“.',
      resetCancel: 'Abbrechen',
      resetConfirm: 'Ja, Spielstand löschen',
      errBoot: 'Beim Start des Spiels ist ein Fehler aufgetreten. Versuche es erneut; tritt er weiter auf, öffne das Spiel in ein paar Minuten neu.',
      errUnexpected: 'Unerwarteter Fehler beim Start des Spiels. Versuche es erneut; tritt er weiter auf, öffne das Spiel in ein paar Minuten neu.',
      errTimeout: 'Das Laden hat zu lange gedauert. Prüfe deine Verbindung und versuche es erneut.',
      errFiles: 'Spieldateien konnten nicht geladen werden. Mache einen harten Neustart mit Strg+F5 oder leere den Cache.',
    },
    zh: {
      reload: '刷新页面',
      retry: '重试',
      resetOpen: '重置存档…',
      resetWarn: '已保存的进度将被永久删除且无法恢复。如果只是暂时的网络问题，请先点击“重试”。',
      resetCancel: '取消',
      resetConfirm: '是，删除存档',
      errBoot: '启动游戏时出错。请重试；如果仍然出现，请几分钟后重新打开游戏。',
      errUnexpected: '启动游戏时发生意外错误。请重试；如果仍然出现，请几分钟后重新打开游戏。',
      errTimeout: '加载时间过长。请检查网络连接后重试。',
      errFiles: '游戏文件加载失败。请使用 Ctrl+F5 强制刷新或清除缓存。',
    },
    es: {
      reload: 'Recargar página',
      retry: 'Reintentar',
      resetOpen: 'Reiniciar partida…',
      resetWarn: 'Tu progreso guardado se borrará de forma permanente y no se puede recuperar. Si es un problema temporal de red, usa primero «Reintentar».',
      resetCancel: 'Cancelar',
      resetConfirm: 'Sí, borrar la partida',
      errBoot: 'Ocurrió un error al iniciar el juego. Reintenta; si sigue pasando, vuelve a abrir el juego dentro de unos minutos.',
      errUnexpected: 'Error inesperado al iniciar el juego. Reintenta; si sigue pasando, vuelve a abrir el juego dentro de unos minutos.',
      errTimeout: 'La carga tardó demasiado. Comprueba tu conexión e inténtalo de nuevo.',
      errFiles: 'No se pudieron cargar los archivos del juego. Haz una recarga forzada con Ctrl+F5 o borra la caché.',
    },
    ru: {
      reload: 'Обновить страницу',
      retry: 'Повторить',
      resetOpen: 'Сбросить сохранение…',
      resetWarn: 'Сохранённый прогресс будет удалён безвозвратно. Если это временная проблема сети, сначала нажмите «Повторить».',
      resetCancel: 'Отмена',
      resetConfirm: 'Да, удалить сохранение',
      errBoot: 'Произошла ошибка при запуске игры. Повторите попытку; если ошибка повторяется, откройте игру через несколько минут.',
      errUnexpected: 'Непредвиденная ошибка при запуске игры. Повторите попытку; если ошибка повторяется, откройте игру через несколько минут.',
      errTimeout: 'Загрузка заняла слишком много времени. Проверьте соединение и повторите попытку.',
      errFiles: 'Не удалось загрузить файлы игры. Выполните жёсткое обновление с помощью Ctrl+F5 или очистите кэш.',
    },
    pt: {
      reload: 'Recarregar página',
      retry: 'Tentar novamente',
      resetOpen: 'Redefinir jogo…',
      resetWarn: 'Seu progresso salvo será apagado permanentemente e não poderá ser recuperado. Se for um problema temporário de rede, use primeiro «Tentar novamente».',
      resetCancel: 'Cancelar',
      resetConfirm: 'Sim, apagar o jogo salvo',
      errBoot: 'Ocorreu um erro ao iniciar o jogo. Tente novamente; se continuar, reabra o jogo daqui a alguns minutos.',
      errUnexpected: 'Erro inesperado ao iniciar o jogo. Tente novamente; se continuar, reabra o jogo daqui a alguns minutos.',
      errTimeout: 'O carregamento demorou demais. Verifique sua conexão e tente novamente.',
      errFiles: 'Falha ao carregar os arquivos do jogo. Faça uma atualização forçada com Ctrl+F5 ou limpe o cache.',
    },
    ja: {
      reload: 'ページを再読み込み',
      retry: '再試行',
      resetOpen: 'セーブをリセット…',
      resetWarn: '保存された進行状況は完全に削除され、復元できません。一時的なネットワークの問題の場合は、まず「再試行」を押してください。',
      resetCancel: 'キャンセル',
      resetConfirm: 'はい、セーブを削除',
      errBoot: 'ゲームの起動中にエラーが発生しました。もう一度お試しください。続く場合は数分後にゲームを開き直してください。',
      errUnexpected: 'ゲームの起動中に予期しないエラーが発生しました。もう一度お試しください。続く場合は数分後にゲームを開き直してください。',
      errTimeout: '読み込みに時間がかかりすぎました。接続を確認して、もう一度お試しください。',
      errFiles: 'ゲームファイルの読み込みに失敗しました。Ctrl+F5 でハード更新するか、キャッシュをクリアしてください。',
    },
    ar: {
      reload: 'إعادة تحميل الصفحة',
      retry: 'إعادة المحاولة',
      resetOpen: 'إعادة تعيين الحفظ…',
      resetWarn: 'سيُحذف تقدمك المحفوظ نهائيًا ولا يمكن استرجاعه. إذا كانت المشكلة شبكة مؤقتة، فاستخدم «إعادة المحاولة» أولًا.',
      resetCancel: 'إلغاء',
      resetConfirm: 'نعم، احذف الحفظ',
      errBoot: 'حدث خطأ أثناء بدء اللعبة. أعد المحاولة؛ وإن استمرت المشكلة فأعد فتح اللعبة بعد دقائق.',
      errUnexpected: 'خطأ غير متوقع أثناء بدء اللعبة. أعد المحاولة؛ وإن استمرت المشكلة فأعد فتح اللعبة بعد دقائق.',
      errTimeout: 'استغرق التحميل وقتًا طويلاً. تحقق من اتصالك وأعد المحاولة.',
      errFiles: 'فشل تحميل ملفات اللعبة. قم بتحديث قوي باستخدام Ctrl+F5 أو امسح ذاكرة التخزين المؤقت.',
    },
    fr: {
      reload: 'Recharger la page',
      retry: 'Réessayer',
      resetOpen: 'Réinitialiser la sauvegarde…',
      resetWarn: 'Votre progression sauvegardée sera supprimée définitivement et ne pourra pas être récupérée. Si c\'est un problème réseau temporaire, utilisez d\'abord « Réessayer ».',
      resetCancel: 'Annuler',
      resetConfirm: 'Oui, supprimer la sauvegarde',
      errBoot: 'Une erreur s\'est produite au démarrage du jeu. Réessayez ; si le problème persiste, rouvrez le jeu dans quelques minutes.',
      errUnexpected: 'Erreur inattendue au démarrage du jeu. Réessayez ; si le problème persiste, rouvrez le jeu dans quelques minutes.',
      errTimeout: 'Le chargement a pris trop de temps. Vérifiez votre connexion et réessayez.',
      errFiles: 'Échec du chargement des fichiers du jeu. Effectuez une actualisation forcée avec Ctrl+F5 ou videz le cache.',
    },
  }

  // Kayıtlı dil → yoksa tarayıcı dili (ilk açılışta İngilizce kullanıcı Türkçe "Yükleniyor…" / hata görmesin) → tr.
  var BOOT_LANG = (function () {
    try {
      var l = localStorage.getItem('baron_lang')
      if (l && BOOT_I18N[l]) return l
    } catch (e) { /* gizli mod */ }
    try {
      var nav = ((navigator.languages && navigator.languages[0]) || navigator.language || '').slice(0, 2).toLowerCase()
      if (nav && BOOT_I18N[nav]) return nav
    } catch (e) { /* noop */ }
    return 'tr'
  })()
  var T = BOOT_I18N[BOOT_LANG] || BOOT_I18N.tr

  // Yükleme metni (index.html #app:empty::after, CSS attr(data-loading)) etkin dilde.
  var LOADING = { tr: 'Yükleniyor…', en: 'Loading…', de: 'Wird geladen…', zh: '加载中…', es: 'Cargando…', ru: 'Загрузка…', pt: 'Carregando…', ja: '読み込み中…', ar: 'جارٍ التحميل…', fr: 'Chargement…' }
  try {
    var appEl = document.getElementById('app')
    if (appEl) { appEl.setAttribute('data-loading', LOADING[BOOT_LANG] || LOADING.tr); if (BOOT_LANG === 'ar') appEl.setAttribute('dir', 'rtl') }
  } catch (e) { /* noop */ }

  function appEmpty() {
    var app = document.getElementById('app')
    return !app || app.children.length === 0
  }

  function clearSaves() {
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i)
        if (!k) continue
        if (k.indexOf('is_imparatorlugu_') === 0 || k === 'para_tuzagi_save_v1') {
          localStorage.removeItem(k)
        }
      }
      localStorage.removeItem('baron_setup_done') // baron_lang is intentionally kept
    } catch (e) {
      console.warn('Kayıt temizlenemedi', e)
    }
  }

  var PRIMARY_BTN = 'padding:10px 16px;border:none;border-radius:10px;background:#fbbf24;color:#0a1628;font-weight:700;cursor:pointer;min-height:44px'
  var DANGER_BTN = 'padding:10px 16px;border:1px solid #f87171;border-radius:10px;background:transparent;color:#f87171;font-weight:700;cursor:pointer;min-height:44px'
  var QUIET_BTN = 'padding:10px 8px;border:none;background:transparent;color:inherit;text-decoration:underline;cursor:pointer;min-height:44px;font-size:14px'

  function bootPara(el, text) {
    var p = document.createElement('p')
    p.textContent = text
    p.style.margin = '0 0 16px'
    el.appendChild(p)
  }

  function bootActions(el) {
    var actions = document.createElement('div')
    actions.style.display = 'flex'
    actions.style.flexWrap = 'wrap'
    actions.style.gap = '10px'
    actions.style.justifyContent = 'center'
    el.appendChild(actions)
    return actions
  }

  // UI-FIX 7: birincil eylem her zaman "Yeniden dene". Kayıt sıfırlama ikinci adımdadır (uyarılı onay).
  function showBootError(message, opts) {
    opts = opts || {}
    var el = document.getElementById('boot-error')
    if (!el) return
    el.style.display = 'block'
    if (BOOT_LANG === 'ar') el.setAttribute('dir', 'rtl')
    el.innerHTML = ''
    bootPara(el, message)

    var actions = bootActions(el)
    var retryBtn = document.createElement('button')
    retryBtn.type = 'button'
    retryBtn.textContent = T.retry
    retryBtn.style.cssText = PRIMARY_BTN
    retryBtn.addEventListener('click', function () {
      location.reload()
    })
    actions.appendChild(retryBtn)

    if (opts.resetSave) {
      var quiet = bootActions(el)
      var resetOpen = document.createElement('button')
      resetOpen.type = 'button'
      resetOpen.textContent = T.resetOpen
      resetOpen.style.cssText = QUIET_BTN
      resetOpen.addEventListener('click', function () {
        showResetConfirm(message)
      })
      quiet.appendChild(resetOpen)
    }

    var app = document.getElementById('app')
    if (app) app.style.display = 'none'
  }

  function showResetConfirm(message) {
    var el = document.getElementById('boot-error')
    if (!el) return
    el.innerHTML = ''
    bootPara(el, T.resetWarn)
    var actions = bootActions(el)
    var cancelBtn = document.createElement('button')
    cancelBtn.type = 'button'
    cancelBtn.textContent = T.resetCancel
    cancelBtn.style.cssText = PRIMARY_BTN
    cancelBtn.addEventListener('click', function () {
      showBootError(message, { resetSave: true })
    })
    actions.appendChild(cancelBtn)
    var confirmBtn = document.createElement('button')
    confirmBtn.type = 'button'
    confirmBtn.textContent = T.resetConfirm
    confirmBtn.style.cssText = DANGER_BTN
    confirmBtn.addEventListener('click', function () {
      clearSaves()
      location.reload()
    })
    actions.appendChild(confirmBtn)
  }

  window.__II_MARK_BOOTED__ = function () {
    booted = true
  }

  window.__II_SHOW_BOOT_ERROR__ = showBootError

  window.addEventListener(
    'error',
    function (e) {
      var target = e.target
      if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK')) {
        var res = target.href || target.src || ''
        // Dış font kaynakları (Google Fonts vb.) KRİTİK DEĞİL — yüklenemese de
        // sistem fontuna düşülür; app boot'unu fail ettirmemeli.
        var isExternalFont =
          /fonts\.googleapis\.com|fonts\.gstatic\.com/.test(res) ||
          (target.tagName === 'LINK' &&
            (target.rel === 'stylesheet' || target.rel === 'preconnect' || target.rel === 'preload') &&
            res.indexOf(location.origin) !== 0)
        if (isExternalFont) {
          if (console && console.warn) console.warn('Dış font yüklenemedi, sistem fontuna geçiliyor:', res)
          return
        }
        showBootError(T.errFiles, { resetSave: false })
        return
      }
      if (!booted && appEmpty()) {
        showBootError(T.errBoot, { resetSave: true })
      }
      console.error(e.error || e.message)
    },
    true,
  )

  window.addEventListener('unhandledrejection', function (e) {
    if (booted) return
    showBootError(T.errUnexpected, { resetSave: true })
    console.error(e.reason)
  })

  window.setTimeout(function () {
    if (booted || !appEmpty()) return
    showBootError(T.errTimeout, { resetSave: true })
  }, BOOT_MS)

  // Outfit fontunu OPSİYONEL/ASENKRON yükle. Hata listener'ı zaten kayıtlı;
  // yüklenemezse hem onerror temizler hem de yukarıdaki guard boot'u fail
  // ettirmez → sistem fontuna sorunsuz fallback.
  try {
    var fontLink = document.createElement('link')
    fontLink.rel = 'stylesheet'
    fontLink.href =
      'https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;800;900&display=swap'
    fontLink.crossOrigin = 'anonymous'
    fontLink.setAttribute('data-optional-font', '1')
    fontLink.onerror = function () {
      try {
        fontLink.remove()
      } catch (e) {}
    }
    document.head.appendChild(fontLink)
  } catch (e) {}
})()
