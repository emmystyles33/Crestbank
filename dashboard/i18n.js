(function () {
  const languages = ["en", "fr", "es", "ar", "pt", "de", "ja", "it", "ru", "tr"];
  const languageNames = {
    en: "English",
    fr: "Français",
    es: "Español",
    ar: "العربية",
    pt: "Português",
    de: "Deutsch",
    ja: "日本語",
    it: "Italiano",
    ru: "Русский",
    tr: "Türkçe"
  };
  const locales = {
    en: "en-US",
    fr: "fr-FR",
    es: "es-ES",
    ar: "ar",
    pt: "pt-PT",
    de: "de-DE",
    ja: "ja-JP",
    it: "it-IT",
    ru: "ru-RU",
    tr: "tr-TR"
  };
  const rows = [
    ["Home", "Accueil", "Inicio", "الرئيسية", "Início", "Startseite", "ホーム", "Home", "Главная", "Ana sayfa"],
    ["Wallet", "Portefeuille", "Billetera", "المحفظة", "Carteira", "Wallet", "ウォレット", "Portafoglio", "Кошелёк", "Cüzdan"],
    ["Cards", "Cartes", "Tarjetas", "البطاقات", "Cartões", "Karten", "カード", "Carte", "Карты", "Kartlar"],
    ["Transactions", "Transactions", "Transacciones", "المعاملات", "Transações", "Transaktionen", "取引", "Transazioni", "Транзакции", "İşlemler"],
    ["Transfer", "Virement", "Transferir", "تحويل", "Transferência", "Überweisung", "振込", "Trasferimento", "Перевод", "Transfer"],
    ["Withdraw", "Retrait", "Retirar", "سحب", "Sacar", "Abheben", "出金", "Prelievo", "Снять", "Çek"],
    ["Fund Wallet", "Approvisionner le portefeuille", "Añadir fondos", "إضافة أموال", "Adicionar fundos", "Wallet aufladen", "ウォレットに入金", "Ricarica portafoglio", "Пополнить кошелёк", "Cüzdana para ekle"],
    ["Swap", "Échange", "Intercambio", "تبديل", "Troca", "Tausch", "交換", "Scambio", "Обмен", "Döviz değişimi"],
    ["Support", "Assistance", "Ayuda", "الدعم", "Suporte", "Support", "サポート", "Assistenza", "Поддержка", "Destek"],
    ["Notifications", "Notifications", "Notificaciones", "الإشعارات", "Notificações", "Benachrichtigungen", "通知", "Notifiche", "Уведомления", "Bildirimler"],
    ["Profile", "Profil", "Perfil", "الملف الشخصي", "Perfil", "Profil", "プロフィール", "Profilo", "Профиль", "Profil"],
    ["Settings", "Paramètres", "Configuración", "الإعدادات", "Configurações", "Einstellungen", "設定", "Impostazioni", "Настройки", "Ayarlar"],
    ["Security", "Sécurité", "Seguridad", "الأمان", "Segurança", "Sicherheit", "セキュリティ", "Sicurezza", "Безопасность", "Güvenlik"],
    ["Log out", "Se déconnecter", "Cerrar sesión", "تسجيل الخروج", "Sair", "Abmelden", "ログアウト", "Esci", "Выйти", "Çıkış yap"],
    ["Log Out", "Se déconnecter", "Cerrar sesión", "تسجيل الخروج", "Sair", "Abmelden", "ログアウト", "Esci", "Выйти", "Çıkış yap"],
    ["Account", "Compte", "Cuenta", "الحساب", "Conta", "Konto", "アカウント", "Account", "Счёт", "Hesap"],
    ["Account navigation", "Navigation du compte", "Navegación de la cuenta", "التنقل في الحساب", "Navegação da conta", "Kontonavigation", "アカウントナビゲーション", "Navigazione account", "Навигация по счёту", "Hesap gezintisi"],
    ["Open navigation", "Ouvrir la navigation", "Abrir navegación", "فتح التنقل", "Abrir navegação", "Navigation öffnen", "ナビゲーションを開く", "Apri navigazione", "Открыть навигацию", "Gezintiyi aç"],
    ["Close navigation", "Fermer la navigation", "Cerrar navegación", "إغلاق التنقل", "Fechar navegação", "Navigation schließen", "ナビゲーションを閉じる", "Chiudi navigazione", "Закрыть навигацию", "Gezintiyi kapat"],
    ["Notifications · CrestBank", "Notifications · CrestBank", "Notificaciones · CrestBank", "الإشعارات · CrestBank", "Notificações · CrestBank", "Benachrichtigungen · CrestBank", "通知 · CrestBank", "Notifiche · CrestBank", "Уведомления · CrestBank", "Bildirimler · CrestBank"],
    ["Welcome", "Bienvenue", "Bienvenido", "مرحبًا", "Boas-vindas", "Willkommen", "ようこそ", "Benvenuto", "Добро пожаловать", "Hoş geldiniz"],
    ["Good morning, {name}", "Bonjour, {name}", "Buenos días, {name}", "صباح الخير، {name}", "Bom dia, {name}", "Guten Morgen, {name}", "おはようございます、{name}", "Buongiorno, {name}", "Доброе утро, {name}", "Günaydın, {name}"],
    ["Good afternoon, {name}", "Bon après-midi, {name}", "Buenas tardes, {name}", "مساء الخير، {name}", "Boa tarde, {name}", "Guten Tag, {name}", "こんにちは、{name}", "Buon pomeriggio, {name}", "Добрый день, {name}", "İyi günler, {name}"],
    ["Good evening, {name}", "Bonsoir, {name}", "Buenas noches, {name}", "مساء الخير، {name}", "Boa noite, {name}", "Guten Abend, {name}", "こんばんは、{name}", "Buonasera, {name}", "Добрый вечер, {name}", "İyi akşamlar, {name}"],
    ["Here's your account at a glance.", "Voici un aperçu de votre compte.", "Aquí tienes un resumen de tu cuenta.", "إليك نظرة عامة على حسابك.", "Aqui está um resumo da sua conta.", "Hier sehen Sie Ihr Konto auf einen Blick.", "アカウントの概要です。", "Ecco una panoramica del tuo account.", "Краткий обзор вашего счёта.", "Hesabınıza genel bakış."],
    ["Activity summary unavailable", "Résumé de l’activité indisponible", "Resumen de actividad no disponible", "ملخص النشاط غير متاح", "Resumo da atividade indisponível", "Aktivitätsübersicht nicht verfügbar", "アクティビティ概要を利用できません", "Riepilogo attività non disponibile", "Сводка активности недоступна", "Etkinlik özeti kullanılamıyor"],
    ["Loading recent activity…", "Chargement de l’activité récente…", "Cargando actividad reciente…", "جارٍ تحميل النشاط الأخير…", "Carregando atividade recente…", "Letzte Aktivitäten werden geladen…", "最近のアクティビティを読み込み中…", "Caricamento delle attività recenti…", "Загрузка недавней активности…", "Son etkinlikler yükleniyor…"],
    ["Loading support contacts…", "Chargement des coordonnées de l’assistance…", "Cargando los contactos de soporte…", "جارٍ تحميل جهات اتصال الدعم…", "Carregando contatos de suporte…", "Supportkontakte werden geladen…", "サポート連絡先を読み込み中…", "Caricamento dei contatti dell’assistenza…", "Загрузка контактов поддержки…", "Destek iletişim bilgileri yükleniyor…"],
    ["No recent account activity.", "Aucune activité récente sur le compte.", "No hay actividad reciente en la cuenta.", "لا يوجد نشاط حديث في الحساب.", "Nenhuma atividade recente na conta.", "Keine aktuellen Kontoaktivitäten.", "最近のアカウントアクティビティはありません。", "Nessuna attività recente sull’account.", "Недавняя активность по счёту отсутствует.", "Son hesap etkinliği yok."],
    ["No review updates have been recorded.", "Aucune mise à jour d’examen n’a été enregistrée.", "No se han registrado actualizaciones de revisión.", "لم يتم تسجيل تحديثات المراجعة.", "Nenhuma atualização de análise foi registrada.", "Es wurden keine Prüfungsaktualisierungen aufgezeichnet.", "審査の更新情報はありません。", "Non sono stati registrati aggiornamenti della revisione.", "Обновления проверки не зарегистрированы.", "İnceleme güncellemesi kaydedilmedi."],
    ["No card requests found.", "Aucune demande de carte trouvée.", "No se encontraron solicitudes de tarjeta.", "لم يتم العثور على طلبات بطاقات.", "Nenhuma solicitação de cartão encontrada.", "Keine Kartenanträge gefunden.", "カード申請が見つかりません。", "Nessuna richiesta di carta trovata.", "Заявки на карту не найдены.", "Kart başvurusu bulunamadı."],
    ["Loading your requests…", "Chargement de vos demandes…", "Cargando tus solicitudes…", "جارٍ تحميل طلباتك…", "Carregando suas solicitações…", "Ihre Anträge werden geladen…", "申請を読み込み中…", "Caricamento delle richieste…", "Загрузка заявок…", "Başvurularınız yükleniyor…"],
    ["The simulated BTC rate is unavailable. Try again shortly.", "Le taux BTC simulé est indisponible. Réessayez bientôt.", "El tipo simulado de BTC no está disponible. Inténtalo de nuevo en breve.", "سعر BTC المحاكى غير متاح. حاول مرة أخرى بعد قليل.", "A cotação simulada de BTC está indisponível. Tente novamente em breve.", "Der simulierte BTC-Kurs ist nicht verfügbar. Bitte versuchen Sie es später erneut.", "シミュレーションBTCレートを利用できません。しばらくしてから再試行してください。", "Il tasso BTC simulato non è disponibile. Riprova tra poco.", "Симулируемый курс BTC недоступен. Повторите попытку позже.", "Simüle BTC kuru kullanılamıyor. Lütfen kısa süre sonra tekrar deneyin."],
    ["Only USD-to-BTC swaps are currently supported.", "Seuls les échanges USD vers BTC sont actuellement pris en charge.", "Actualmente solo se admiten intercambios de USD a BTC.", "ندعم حاليًا تبديل الدولار إلى البيتكوين فقط.", "No momento, só há suporte para trocas de USD para BTC.", "Derzeit werden nur USD-zu-BTC-Tausche unterstützt.", "現在はUSDからBTCへの交換のみ対応しています。", "Attualmente sono supportati solo gli scambi da USD a BTC.", "Сейчас поддерживается только обмен USD на BTC.", "Şu anda yalnızca USD'den BTC'ye dönüşüm destekleniyor."],
    ["Enter a valid USD amount greater than zero.", "Saisissez un montant USD valide supérieur à zéro.", "Introduce un importe válido en USD superior a cero.", "أدخل مبلغًا صحيحًا بالدولار أكبر من صفر.", "Insira um valor válido em USD maior que zero.", "Geben Sie einen gültigen USD-Betrag größer als null ein.", "0より大きい有効なUSD金額を入力してください。", "Inserisci un importo USD valido maggiore di zero.", "Введите допустимую сумму в USD больше нуля.", "Sıfırdan büyük geçerli bir USD tutarı girin."],
    ["The minimum swap is $10.00 USD.", "L’échange minimum est de 10,00 $ USD.", "El intercambio mínimo es de 10,00 USD.", "الحد الأدنى للتبديل هو 10.00 دولار أمريكي.", "A troca mínima é de US$ 10,00.", "Der Mindesttauschbetrag beträgt 10,00 USD.", "最小交換額は10.00 USDです。", "L’importo minimo di scambio è di 10,00 USD.", "Минимальная сумма обмена — 10,00 USD.", "Minimum dönüşüm tutarı 10,00 USD'dir."],
    ["This amount is above your available USD balance.", "Ce montant dépasse votre solde USD disponible.", "Este importe supera tu saldo disponible en USD.", "هذا المبلغ يتجاوز رصيدك المتاح بالدولار.", "Este valor excede seu saldo disponível em USD.", "Dieser Betrag übersteigt Ihr verfügbares USD-Guthaben.", "この金額は利用可能なUSD残高を超えています。", "Questo importo supera il saldo USD disponibile.", "Эта сумма превышает доступный баланс в USD.", "Bu tutar kullanılabilir USD bakiyenizi aşıyor."],
    ["Submitting the authenticated swap. Please wait…", "Envoi de l’échange authentifié. Veuillez patienter…", "Enviando el intercambio autenticado. Espera…", "جارٍ إرسال التبديل الموثّق. يُرجى الانتظار…", "Enviando a troca autenticada. Aguarde…", "Der authentifizierte Tausch wird gesendet. Bitte warten…", "認証済みの交換を送信中です。お待ちください…", "Invio dello scambio autenticato. Attendi…", "Отправка обмена с проверкой подлинности. Подождите…", "Kimliği doğrulanmış dönüşüm gönderiliyor. Lütfen bekleyin…"],
    ["Processing swap…", "Échange en cours…", "Procesando intercambio…", "جارٍ تنفيذ التبديل…", "Processando troca…", "Tausch wird verarbeitet…", "交換を処理中…", "Scambio in corso…", "Обработка обмена…", "Dönüşüm işleniyor…"],
    ["Password changes are unavailable in this preview. No password was saved.", "La modification du mot de passe n’est pas disponible dans cet aperçu. Aucun mot de passe n’a été enregistré.", "El cambio de contraseña no está disponible en esta vista previa. No se guardó ninguna contraseña.", "تغيير كلمة المرور غير متاح في هذه المعاينة. لم يتم حفظ كلمة مرور.", "A alteração de senha não está disponível nesta prévia. Nenhuma senha foi salva.", "Passwortänderungen sind in dieser Vorschau nicht verfügbar. Es wurde kein Passwort gespeichert.", "このプレビューではパスワードを変更できません。パスワードは保存されていません。", "La modifica della password non è disponibile in questa anteprima. Nessuna password è stata salvata.", "Изменение пароля недоступно в этом режиме предварительного просмотра. Пароль не сохранён.", "Bu önizlemede parola değiştirilemiyor. Hiçbir parola kaydedilmedi."],
    ["Personal Information", "Informations personnelles", "Información personal", "المعلومات الشخصية", "Informações pessoais", "Persönliche Informationen", "個人情報", "Informazioni personali", "Личная информация", "Kişisel bilgiler"],
    ["Full name", "Nom complet", "Nombre completo", "الاسم الكامل", "Nome completo", "Vollständiger Name", "氏名", "Nome completo", "Полное имя", "Ad soyad"],
    ["Email address", "Adresse e-mail", "Correo electrónico", "البريد الإلكتروني", "Endereço de e-mail", "E-Mail-Adresse", "メールアドレス", "Indirizzo e-mail", "Электронная почта", "E-posta adresi"],
    ["Phone number", "Numéro de téléphone", "Número de teléfono", "رقم الهاتف", "Número de telefone", "Telefonnummer", "電話番号", "Numero di telefono", "Номер телефона", "Telefon numarası"],
    ["Country", "Pays", "País", "البلد", "País", "Land", "国", "Paese", "Страна", "Ülke"],
    ["State/Province", "État/Province", "Estado/Provincia", "الولاية/المقاطعة", "Estado/Província", "Bundesland/Provinz", "州/県", "Stato/Provincia", "Штат/Провинция", "Eyalet/İl"],
    ["City", "Ville", "Ciudad", "المدينة", "Cidade", "Stadt", "市区町村", "Città", "Город", "Şehir"],
    ["Residential address", "Adresse résidentielle", "Dirección residencial", "عنوان السكن", "Endereço residencial", "Wohnadresse", "住所", "Indirizzo di residenza", "Адрес проживания", "İkamet adresi"],
    ["Postal/ZIP code", "Code postal", "Código postal", "الرمز البريدي", "Código postal", "Postleitzahl", "郵便番号", "Codice postale", "Почтовый индекс", "Posta kodu"],
    ["Not provided", "Non renseigné", "No proporcionado", "غير متوفر", "Não fornecido", "Nicht angegeben", "未入力", "Non fornito", "Не указано", "Belirtilmedi"],
    ["Customer profile", "Profil client", "Perfil del cliente", "ملف العميل", "Perfil do cliente", "Kundenprofil", "顧客プロフィール", "Profilo cliente", "Профиль клиента", "Müşteri profili"],
    ["Stay in the know", "Restez informé", "Mantente al día", "ابقَ على اطلاع", "Fique por dentro", "Bleiben Sie informiert", "最新情報を確認", "Resta aggiornato", "Будьте в курсе", "Haberdar olun"],
    ["Messages from CrestBank about your account appear here.", "Les messages de CrestBank concernant votre compte apparaissent ici.", "Aquí aparecen los mensajes de CrestBank sobre tu cuenta.", "تظهر هنا رسائل CrestBank المتعلقة بحسابك.", "As mensagens da CrestBank sobre sua conta aparecem aqui.", "Nachrichten von CrestBank zu Ihrem Konto erscheinen hier.", "CrestBankからのお知らせがここに表示されます。", "Qui appaiono i messaggi di CrestBank sul tuo account.", "Здесь отображаются сообщения CrestBank о вашем счёте.", "CrestBank'in hesabınızla ilgili mesajları burada görünür."],
    ["Mark all as read", "Tout marquer comme lu", "Marcar todo como leído", "تحديد الكل كمقروء", "Marcar tudo como lido", "Alle als gelesen markieren", "すべて既読にする", "Segna tutto come letto", "Отметить всё как прочитанное", "Tümünü okundu olarak işaretle"],
    ["You're all caught up.", "Vous êtes à jour.", "Estás al día.", "لقد اطلعت على كل شيء.", "Você está em dia.", "Sie sind auf dem neuesten Stand.", "未読のお知らせはありません。", "Hai letto tutto.", "Новых уведомлений нет.", "Hepsini gördünüz."],
    ["You have no notifications.", "Vous n’avez aucune notification.", "No tienes notificaciones.", "ليس لديك إشعارات.", "Você não tem notificações.", "Sie haben keine Benachrichtigungen.", "通知はありません。", "Non hai notifiche.", "У вас нет уведомлений.", "Bildiriminiz yok."],
    ["Mark as read", "Marquer comme lu", "Marcar como leído", "تحديد كمقروء", "Marcar como lido", "Als gelesen markieren", "既読にする", "Segna come letto", "Отметить как прочитанное", "Okundu olarak işaretle"],
    ["Read", "Lu", "Leído", "مقروء", "Lido", "Gelesen", "既読", "Letto", "Прочитано", "Okundu"],
    ["Read status unavailable", "Statut de lecture indisponible", "Estado de lectura no disponible", "حالة القراءة غير متاحة", "Status de leitura indisponível", "Lesestatus nicht verfügbar", "既読状況を取得できません", "Stato di lettura non disponibile", "Статус прочтения недоступен", "Okunma durumu kullanılamıyor"],
    ["Loading…", "Chargement…", "Cargando…", "جارٍ التحميل…", "Carregando…", "Wird geladen…", "読み込み中…", "Caricamento…", "Загрузка…", "Yükleniyor…"],
    ["Unavailable", "Indisponible", "No disponible", "غير متاح", "Indisponível", "Nicht verfügbar", "利用できません", "Non disponibile", "Недоступно", "Kullanılamıyor"],
    ["Save preferences", "Enregistrer les préférences", "Guardar preferencias", "حفظ التفضيلات", "Salvar preferências", "Einstellungen speichern", "設定を保存", "Salva preferenze", "Сохранить настройки", "Tercihleri kaydet"],
    ["Preferences saved on this browser.", "Préférences enregistrées dans ce navigateur.", "Preferencias guardadas en este navegador.", "تم حفظ التفضيلات في هذا المتصفح.", "Preferências salvas neste navegador.", "Einstellungen in diesem Browser gespeichert.", "設定をこのブラウザーに保存しました。", "Preferenze salvate in questo browser.", "Настройки сохранены в этом браузере.", "Tercihler bu tarayıcıya kaydedildi."],
    ["Appearance", "Apparence", "Apariencia", "المظهر", "Aparência", "Darstellung", "外観", "Aspetto", "Внешний вид", "Görünüm"],
    ["Theme", "Thème", "Tema", "السمة", "Tema", "Design", "テーマ", "Tema", "Тема", "Tema"],
    ["Light", "Clair", "Claro", "فاتح", "Claro", "Hell", "ライト", "Chiaro", "Светлая", "Açık"],
    ["Dark", "Sombre", "Oscuro", "داكن", "Escuro", "Dunkel", "ダーク", "Scuro", "Тёмная", "Koyu"],
    ["Language", "Langue", "Idioma", "اللغة", "Idioma", "Sprache", "言語", "Lingua", "Язык", "Dil"],
    ["Language options", "Options de langue", "Opciones de idioma", "خيارات اللغة", "Opções de idioma", "Sprachoptionen", "言語オプション", "Opzioni lingua", "Языковые параметры", "Dil seçenekleri"],
    ["Privacy", "Confidentialité", "Privacidad", "الخصوصية", "Privacidade", "Datenschutz", "プライバシー", "Privacy", "Конфиденциальность", "Gizlilik"],
    ["Hide balances by default", "Masquer les soldes par défaut", "Ocultar saldos de forma predeterminada", "إخفاء الأرصدة افتراضيًا", "Ocultar saldos por padrão", "Guthaben standardmäßig ausblenden", "残高をデフォルトで非表示", "Nascondi i saldi per impostazione predefinita", "Скрывать баланс по умолчанию", "Bakiyeleri varsayılan olarak gizle"],
    ["Balances stay hidden until you select the eye icon.", "Les soldes restent masqués jusqu’à ce que vous sélectionniez l’icône en forme d’œil.", "Los saldos permanecen ocultos hasta que selecciones el icono del ojo.", "تظل الأرصدة مخفية حتى تحدد رمز العين.", "Os saldos ficam ocultos até você selecionar o ícone de olho.", "Guthaben bleiben verborgen, bis Sie das Augensymbol auswählen.", "目のアイコンを選択するまで残高は非表示です。", "I saldi restano nascosti finché non selezioni l’icona dell’occhio.", "Баланс скрыт, пока вы не нажмёте значок глаза.", "Göz simgesini seçene kadar bakiyeler gizli kalır."],
    ["Language preference saved.", "Préférence linguistique enregistrée.", "Preferencia de idioma guardada.", "تم حفظ تفضيل اللغة.", "Preferência de idioma salva.", "Spracheinstellung gespeichert.", "言語設定を保存しました。", "Preferenza della lingua salvata.", "Языковые настройки сохранены.", "Dil tercihi kaydedildi."],
    ["Could not save your language preference. Please try again.", "Impossible d’enregistrer votre préférence linguistique. Veuillez réessayer.", "No se pudo guardar tu preferencia de idioma. Inténtalo de nuevo.", "تعذر حفظ تفضيل اللغة. يُرجى المحاولة مرة أخرى.", "Não foi possível salvar sua preferência de idioma. Tente novamente.", "Ihre Spracheinstellung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.", "言語設定を保存できませんでした。もう一度お試しください。", "Impossibile salvare la preferenza della lingua. Riprova.", "Не удалось сохранить языковые настройки. Повторите попытку.", "Dil tercihiniz kaydedilemedi. Lütfen tekrar deneyin."],
    ["Language preference is only saved to this customer account.", "La préférence linguistique est enregistrée uniquement sur ce compte client.", "La preferencia de idioma solo se guarda en esta cuenta de cliente.", "يُحفظ تفضيل اللغة لهذا الحساب فقط.", "A preferência de idioma é salva somente nesta conta de cliente.", "Die Spracheinstellung wird nur für dieses Kundenkonto gespeichert.", "言語設定はこの顧客アカウントにのみ保存されます。", "La preferenza linguistica viene salvata solo su questo account cliente.", "Языковые настройки сохраняются только для этой учётной записи.", "Dil tercihi yalnızca bu müşteri hesabına kaydedilir."],
    ["Notifications", "Notifications", "Notificaciones", "الإشعارات", "Notificações", "Benachrichtigungen", "通知", "Notifiche", "Уведомления", "Bildirimler"],
    ["Choose which sample activity alerts to show in your account.", "Choisissez les alertes d’activité de démonstration à afficher dans votre compte.", "Elige qué alertas de actividad de muestra quieres ver en tu cuenta.", "اختر تنبيهات النشاط التجريبية التي تريد عرضها في حسابك.", "Escolha quais alertas de atividade de exemplo exibir na sua conta.", "Wählen Sie, welche Beispiel-Aktivitätshinweise in Ihrem Konto angezeigt werden.", "アカウントに表示するサンプル通知を選択してください。", "Scegli quali avvisi di attività di esempio mostrare nel tuo account.", "Выберите демонстрационные уведомления об активности для своего счёта.", "Hesabınızda gösterilecek örnek etkinlik uyarılarını seçin."],
    ["Transfers and payments", "Virements et paiements", "Transferencias y pagos", "التحويلات والمدفوعات", "Transferências e pagamentos", "Überweisungen und Zahlungen", "振込と支払い", "Trasferimenti e pagamenti", "Переводы и платежи", "Transferler ve ödemeler"],
    ["Activity and status updates", "Mises à jour de l’activité et du statut", "Actualizaciones de actividad y estado", "تحديثات النشاط والحالة", "Atualizações de atividade e status", "Aktivitäts- und Statusaktualisierungen", "アクティビティとステータスの更新", "Aggiornamenti su attività e stato", "Обновления активности и статуса", "Etkinlik ve durum güncellemeleri"],
    ["Card activity", "Activité de la carte", "Actividad de la tarjeta", "نشاط البطاقة", "Atividade do cartão", "Kartenaktivität", "カードの利用状況", "Attività della carta", "Операции по карте", "Kart etkinliği"],
    ["Card use and card request updates", "Utilisation de la carte et mises à jour des demandes", "Uso de la tarjeta y actualizaciones de solicitudes", "استخدام البطاقة وتحديثات الطلبات", "Uso do cartão e atualizações de solicitações", "Kartennutzung und Aktualisierungen von Kartenanträgen", "カード利用と申請状況の更新", "Utilizzo della carta e aggiornamenti delle richieste", "Использование карты и обновления заявок", "Kart kullanımı ve başvuru güncellemeleri"],
    ["Product updates", "Mises à jour du produit", "Novedades del producto", "تحديثات المنتج", "Atualizações do produto", "Produktneuigkeiten", "製品の更新", "Aggiornamenti sul prodotto", "Обновления продукта", "Ürün güncellemeleri"],
    ["News and feature announcements", "Actualités et annonces de fonctionnalités", "Noticias y anuncios de funciones", "الأخبار وإعلانات الميزات", "Novidades e anúncios de recursos", "Neuigkeiten und Funktionsankündigungen", "ニュースと機能のお知らせ", "Novità e annunci sulle funzionalità", "Новости и объявления о функциях", "Haberler ve özellik duyuruları"],
    ["Password", "Mot de passe", "Contraseña", "كلمة المرور", "Senha", "Passwort", "パスワード", "Password", "Пароль", "Parola"],
    ["Use a strong password you do not use on other websites.", "Utilisez un mot de passe robuste que vous n’utilisez pas sur d’autres sites.", "Usa una contraseña segura que no utilices en otros sitios web.", "استخدم كلمة مرور قوية لا تستخدمها في مواقع أخرى.", "Use uma senha forte que você não use em outros sites.", "Verwenden Sie ein starkes Passwort, das Sie nicht auf anderen Websites nutzen.", "他のウェブサイトで使っていない強力なパスワードを使用してください。", "Usa una password complessa che non utilizzi su altri siti.", "Используйте надёжный пароль, который не применяете на других сайтах.", "Başka web sitelerinde kullanmadığınız güçlü bir parola seçin."],
    ["Current password", "Mot de passe actuel", "Contraseña actual", "كلمة المرور الحالية", "Senha atual", "Aktuelles Passwort", "現在のパスワード", "Password attuale", "Текущий пароль", "Mevcut parola"],
    ["New password", "Nouveau mot de passe", "Nueva contraseña", "كلمة المرور الجديدة", "Nova senha", "Neues Passwort", "新しいパスワード", "Nuova password", "Новый пароль", "Yeni parola"],
    ["Confirm new password", "Confirmer le nouveau mot de passe", "Confirmar nueva contraseña", "تأكيد كلمة المرور الجديدة", "Confirme a nova senha", "Neues Passwort bestätigen", "新しいパスワードを確認", "Conferma la nuova password", "Подтвердите новый пароль", "Yeni parolayı onayla"],
    ["8+ characters with upper & lower case, a number and a symbol.", "8 caractères ou plus avec majuscules, minuscules, un chiffre et un symbole.", "8 caracteres o más con mayúsculas, minúsculas, un número y un símbolo.", "8 أحرف أو أكثر مع أحرف كبيرة وصغيرة ورقم ورمز.", "8 ou mais caracteres com letras maiúsculas e minúsculas, número e símbolo.", "Mindestens 8 Zeichen mit Groß- und Kleinbuchstaben, einer Zahl und einem Symbol.", "大文字・小文字・数字・記号を含む8文字以上。", "Almeno 8 caratteri con maiuscole, minuscole, un numero e un simbolo.", "Не менее 8 символов, включая заглавные и строчные буквы, цифру и символ.", "Büyük ve küçük harf, rakam ve sembol içeren en az 8 karakter."],
    ["Change password", "Modifier le mot de passe", "Cambiar contraseña", "تغيير كلمة المرور", "Alterar senha", "Passwort ändern", "パスワードを変更", "Cambia password", "Изменить пароль", "Parolayı değiştir"],
    ["About and policies", "À propos et politiques", "Acerca de y políticas", "حول والسياسات", "Sobre e políticas", "Informationen und Richtlinien", "概要とポリシー", "Informazioni e normative", "О проекте и правила", "Hakkında ve politikalar"],
    ["Terms of Service", "Conditions d’utilisation", "Términos del servicio", "شروط الخدمة", "Termos de Serviço", "Nutzungsbedingungen", "利用規約", "Termini di servizio", "Условия использования", "Kullanım koşulları"],
    ["Privacy Policy", "Politique de confidentialité", "Política de privacidad", "سياسة الخصوصية", "Política de Privacidade", "Datenschutzerklärung", "プライバシーポリシー", "Informativa sulla privacy", "Политика конфиденциальности", "Gizlilik politikası"],
    ["About", "À propos", "Acerca de", "حول", "Sobre", "Über uns", "概要", "Informazioni", "О CrestBank", "Hakkında"],
    ["See all", "Tout voir", "Ver todo", "عرض الكل", "Ver tudo", "Alle anzeigen", "すべて表示", "Mostra tutto", "Показать всё", "Tümünü gör"],
    ["Recent activity", "Activité récente", "Actividad reciente", "النشاط الأخير", "Atividade recente", "Letzte Aktivitäten", "最近のアクティビティ", "Attività recente", "Недавняя активность", "Son etkinlikler"],
    ["No recent account activity.", "Aucune activité récente sur le compte.", "No hay actividad reciente en la cuenta.", "لا يوجد نشاط حديث في الحساب.", "Nenhuma atividade recente na conta.", "Keine aktuellen Kontoaktivitäten.", "最近のアカウントアクティビティはありません。", "Nessuna attività recente sull’account.", "Недавняя активность по счёту отсутствует.", "Son hesap etkinliği yok."],
    ["Quick actions", "Actions rapides", "Acciones rápidas", "إجراءات سريعة", "Ações rápidas", "Schnellaktionen", "クイック操作", "Azioni rapide", "Быстрые действия", "Hızlı işlemler"],
    ["Account balance", "Solde du compte", "Saldo de la cuenta", "رصيد الحساب", "Saldo da conta", "Kontostand", "口座残高", "Saldo del conto", "Баланс счёта", "Hesap bakiyesi"],
    ["Total Balance", "Solde total", "Saldo total", "إجمالي الرصيد", "Saldo total", "Gesamtsaldo", "合計残高", "Saldo totale", "Общий баланс", "Toplam bakiye"],
    ["Total account balance", "Solde total du compte", "Saldo total de la cuenta", "إجمالي رصيد الحساب", "Saldo total da conta", "Gesamtkontostand", "口座の合計残高", "Saldo totale del conto", "Общий баланс счёта", "Toplam hesap bakiyesi"],
    ["Send money", "Envoyer de l’argent", "Enviar dinero", "إرسال الأموال", "Enviar dinheiro", "Geld senden", "送金", "Invia denaro", "Отправить деньги", "Para gönder"],
    ["Make a transfer", "Effectuer un virement", "Realizar una transferencia", "إجراء تحويل", "Fazer uma transferência", "Überweisung tätigen", "振込を行う", "Effettua un trasferimento", "Сделать перевод", "Transfer yap"],
    ["Fund Your Wallet", "Approvisionner votre portefeuille", "Añadir fondos a tu billetera", "أضف أموالًا إلى محفظتك", "Adicione fundos à sua carteira", "Wallet aufladen", "ウォレットに入金", "Aggiungi fondi al portafoglio", "Пополнить кошелёк", "Cüzdanınıza para ekleyin"],
    ["Exchange Rate", "Taux de change", "Tipo de cambio", "سعر الصرف", "Taxa de câmbio", "Wechselkurs", "為替レート", "Tasso di cambio", "Обменный курс", "Döviz kuru"],
    ["Amount", "Montant", "Importe", "المبلغ", "Valor", "Betrag", "金額", "Importo", "Сумма", "Tutar"],
    ["Amount to swap", "Montant à échanger", "Importe a intercambiar", "المبلغ المراد تبديله", "Valor para trocar", "Zu tauschender Betrag", "交換する金額", "Importo da scambiare", "Сумма обмена", "Değiştirilecek tutar"],
    ["Swap Now", "Échanger maintenant", "Intercambiar ahora", "تبديل الآن", "Trocar agora", "Jetzt tauschen", "今すぐ交換", "Scambia ora", "Обменять сейчас", "Şimdi değiştir"],
    ["Only USD to BTC swaps are supported", "Seuls les échanges USD vers BTC sont pris en charge", "Solo se admiten intercambios de USD a BTC", "ندعم فقط تبديل الدولار إلى البيتكوين", "Só há suporte para trocas de USD para BTC", "Es werden nur USD-zu-BTC-Tausche unterstützt", "USDからBTCへの交換のみ対応しています", "Sono supportati solo gli scambi da USD a BTC", "Поддерживается только обмен USD на BTC", "Yalnızca USD'den BTC'ye dönüşüm desteklenir"],
    ["Transaction history", "Historique des transactions", "Historial de transacciones", "سجل المعاملات", "Histórico de transações", "Transaktionsverlauf", "取引履歴", "Cronologia delle transazioni", "История транзакций", "İşlem geçmişi"],
    ["Filter transactions", "Filtrer les transactions", "Filtrar transacciones", "تصفية المعاملات", "Filtrar transações", "Transaktionen filtern", "取引を絞り込む", "Filtra transazioni", "Фильтр транзакций", "İşlemleri filtrele"],
    ["No transactions in this category yet.", "Aucune transaction dans cette catégorie pour le moment.", "Aún no hay transacciones en esta categoría.", "لا توجد معاملات في هذه الفئة حتى الآن.", "Ainda não há transações nesta categoria.", "In dieser Kategorie gibt es noch keine Transaktionen.", "このカテゴリの取引はまだありません。", "Nessuna transazione in questa categoria.", "В этой категории пока нет транзакций.", "Bu kategoride henüz işlem yok."],
    ["No recorded transactions were found.", "Aucune transaction enregistrée n’a été trouvée.", "No se encontraron transacciones registradas.", "لم يتم العثور على معاملات مسجلة.", "Nenhuma transação registrada foi encontrada.", "Es wurden keine Transaktionen gefunden.", "記録された取引はありません。", "Non sono state trovate transazioni registrate.", "Записанные транзакции не найдены.", "Kayıtlı işlem bulunamadı."],
    ["Back", "Retour", "Volver", "رجوع", "Voltar", "Zurück", "戻る", "Indietro", "Назад", "Geri"],
    ["Cancel", "Annuler", "Cancelar", "إلغاء", "Cancelar", "Abbrechen", "キャンセル", "Annulla", "Отмена", "İptal"],
    ["Close", "Fermer", "Cerrar", "إغلاق", "Fechar", "Schließen", "閉じる", "Chiudi", "Закрыть", "Kapat"],
    ["Continue", "Continuer", "Continuar", "متابعة", "Continuar", "Weiter", "続行", "Continua", "Продолжить", "Devam et"],
    ["Submit request", "Envoyer la demande", "Enviar solicitud", "إرسال الطلب", "Enviar solicitação", "Anfrage senden", "申請を送信", "Invia richiesta", "Отправить запрос", "Talebi gönder"],
    ["Select country", "Sélectionner un pays", "Seleccionar país", "اختر البلد", "Selecionar país", "Land auswählen", "国を選択", "Seleziona il paese", "Выберите страну", "Ülke seçin"],
    ["Description", "Description", "Descripción", "الوصف", "Descrição", "Beschreibung", "説明", "Descrizione", "Описание", "Açıklama"],
    ["Message", "Message", "Mensaje", "الرسالة", "Mensagem", "Nachricht", "メッセージ", "Messaggio", "Сообщение", "Mesaj"],
    ["Help Center", "Centre d’aide", "Centro de ayuda", "مركز المساعدة", "Central de ajuda", "Hilfe-Center", "ヘルプセンター", "Centro assistenza", "Центр помощи", "Yardım merkezi"],
    ["Contact support", "Contacter l’assistance", "Contactar con soporte", "تواصل مع الدعم", "Contatar o suporte", "Support kontaktieren", "サポートに問い合わせる", "Contatta l’assistenza", "Связаться с поддержкой", "Destek ekibiyle iletişime geç"],
    ["Profile shortcuts", "Raccourcis du profil", "Accesos directos del perfil", "اختصارات الملف الشخصي", "Atalhos do perfil", "Profilverknüpfungen", "プロフィールのショートカット", "Collegamenti del profilo", "Ярлыки профиля", "Profil kısayolları"],
    ["Account settings", "Paramètres du compte", "Configuración de la cuenta", "إعدادات الحساب", "Configurações da conta", "Kontoeinstellungen", "アカウント設定", "Impostazioni account", "Настройки счёта", "Hesap ayarları"],
    ["Security center", "Centre de sécurité", "Centro de seguridad", "مركز الأمان", "Central de segurança", "Sicherheitscenter", "セキュリティセンター", "Centro sicurezza", "Центр безопасности", "Güvenlik merkezi"],
    ["Your card requests", "Vos demandes de carte", "Tus solicitudes de tarjeta", "طلبات بطاقتك", "Suas solicitações de cartão", "Ihre Kartenanträge", "カード申請", "Le tue richieste di carta", "Ваши заявки на карту", "Kart başvurularınız"],
    ["You don't have an active card yet.", "Vous n’avez pas encore de carte active.", "Aún no tienes una tarjeta activa.", "ليس لديك بطاقة نشطة حتى الآن.", "Você ainda não tem um cartão ativo.", "Sie haben noch keine aktive Karte.", "有効なカードはまだありません。", "Non hai ancora una carta attiva.", "У вас пока нет активной карты.", "Henüz etkin bir kartınız yok."],
    ["Withdrawals", "Retraits", "Retiros", "السحوبات", "Saques", "Abhebungen", "出金", "Prelievi", "Снятия", "Para çekme"],
    ["Transfer failed", "Échec du virement", "La transferencia falló", "فشل التحويل", "Falha na transferência", "Überweisung fehlgeschlagen", "振込に失敗しました", "Trasferimento non riuscito", "Перевод не выполнен", "Transfer başarısız"],
    ["Withdrawal failed", "Échec du retrait", "El retiro falló", "فشل السحب", "Falha no saque", "Abhebung fehlgeschlagen", "出金に失敗しました", "Prelievo non riuscito", "Не удалось снять средства", "Para çekme başarısız"],
    ["Loading your notifications…", "Chargement de vos notifications…", "Cargando tus notificaciones…", "جارٍ تحميل إشعاراتك…", "Carregando suas notificações…", "Ihre Benachrichtigungen werden geladen…", "通知を読み込み中…", "Caricamento delle notifiche…", "Загрузка уведомлений…", "Bildirimleriniz yükleniyor…"],
    ["Loading your transactions from Supabase…", "Chargement de vos transactions depuis Supabase…", "Cargando tus transacciones desde Supabase…", "جارٍ تحميل معاملاتك من Supabase…", "Carregando suas transações do Supabase…", "Ihre Transaktionen werden aus Supabase geladen…", "Supabaseから取引を読み込み中…", "Caricamento delle transazioni da Supabase…", "Загрузка транзакций из Supabase…", "Supabase işlemleriniz yükleniyor…"],
    ["Recent activity could not be loaded. Please try again later.", "Impossible de charger l’activité récente. Veuillez réessayer plus tard.", "No se pudo cargar la actividad reciente. Inténtalo más tarde.", "تعذر تحميل النشاط الأخير. يُرجى المحاولة لاحقًا.", "Não foi possível carregar a atividade recente. Tente novamente mais tarde.", "Die letzten Aktivitäten konnten nicht geladen werden. Bitte versuchen Sie es später erneut.", "最近のアクティビティを読み込めませんでした。後でもう一度お試しください。", "Impossibile caricare le attività recenti. Riprova più tardi.", "Не удалось загрузить недавнюю активность. Повторите попытку позже.", "Son etkinlikler yüklenemedi. Lütfen daha sonra tekrar deneyin."],
    ["Try again", "Réessayer", "Intentar de nuevo", "حاول مرة أخرى", "Tentar novamente", "Erneut versuchen", "再試行", "Riprova", "Повторить попытку", "Tekrar dene"],
    ["Date not available", "Date non disponible", "Fecha no disponible", "التاريخ غير متاح", "Data indisponível", "Datum nicht verfügbar", "日付はありません", "Data non disponibile", "Дата недоступна", "Tarih mevcut değil"],
    ["Estimated Received", "Montant estimé reçu", "Importe estimado recibido", "المبلغ المستلم المقدّر", "Valor estimado recebido", "Voraussichtlich erhalten", "受取予定額", "Importo stimato ricevuto", "Ожидаемая сумма получения", "Tahmini alınacak tutar"],
    ["Simulated demo balance — not real funds", "Solde de démonstration simulé — fonds non réels", "Saldo de demostración simulado — no son fondos reales", "رصيد تجريبي محاكى — ليس أموالًا حقيقية", "Saldo de demonstração simulado — não são fundos reais", "Simulierter Demo-Kontostand — kein echtes Geld", "シミュレーション残高 — 実際の資金ではありません", "Saldo demo simulato — non sono fondi reali", "Симулированный демонстрационный баланс — не реальные средства", "Simüle demo bakiyesi — gerçek para değildir"],
    ["USD to BTC swap completed", "Échange USD vers BTC terminé", "Intercambio de USD a BTC completado", "اكتمل تبديل الدولار إلى البيتكوين", "Troca de USD para BTC concluída", "USD-zu-BTC-Tausch abgeschlossen", "USDからBTCへの交換が完了しました", "Scambio USD-BTC completato", "Обмен USD на BTC завершён", "USD'den BTC'ye dönüşüm tamamlandı"],
    ["USD to BTC successful", "USD vers BTC réussi", "USD a BTC exitoso", "تم تبديل الدولار إلى البيتكوين بنجاح", "USD para BTC concluído com sucesso", "USD-zu-BTC erfolgreich", "USDからBTCへの交換に成功", "USD-BTC completato con successo", "Обмен USD на BTC выполнен успешно", "USD'den BTC'ye başarılı"],
    ["Deposit", "Dépôt", "Depósito", "إيداع", "Depósito", "Einzahlung", "入金", "Deposito", "Пополнение", "Para yatırma"],
    ["Withdraw", "Retrait", "Retiro", "سحب", "Saque", "Abheben", "出金", "Prelievo", "Снятие", "Para çekme"],
    ["Read status unavailable", "Statut de lecture indisponible", "Estado de lectura no disponible", "حالة القراءة غير متاحة", "Status de leitura indisponível", "Lesestatus nicht verfügbar", "既読状況を取得できません", "Stato di lettura non disponibile", "Статус прочтения недоступен", "Okunma durumu kullanılamıyor"]
  ];
  const dictionaries = Object.fromEntries(languages.map((language) => [language, {}]));
  for (const row of rows) {
    for (let index = 0; index < languages.length; index += 1) {
      dictionaries[languages[index]][row[0]] = row[index];
    }
  }

  const sourceText = new WeakMap();
  const sourceAttributes = new WeakMap();
  let currentLanguage = "en";
  let observer;

  function t(key, variables = {}) {
    const template = dictionaries[currentLanguage]?.[key] || dictionaries.en[key] || key;
    return String(template).replace(/\{(\w+)\}/g, (_, name) =>
      Object.prototype.hasOwnProperty.call(variables, name) ? String(variables[name]) : `{${name}}`
    );
  }

  function translateTextNode(node) {
    if (!node || !node.parentElement
      || node.parentElement.closest("script,style,textarea,input,select,[data-customer-data]")) return;
    const source = (sourceText.has(node) ? sourceText.get(node) : node.data).trim();
    const translated = dictionaries[currentLanguage]?.[source];
    if (!translated) return;
    if (!sourceText.has(node)) sourceText.set(node, node.data);
    const leading = node.data.match(/^\s*/)?.[0] || "";
    const trailing = node.data.match(/\s*$/)?.[0] || "";
    const next = `${leading}${translated}${trailing}`;
    if (node.data !== next) node.data = next;
  }

  function translateElement(element) {
    if (element.nodeType === Node.TEXT_NODE) {
      translateTextNode(element);
      return;
    }
    if (element.nodeType !== Node.ELEMENT_NODE) return;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) translateTextNode(node);
    ["aria-label", "aria-description", "placeholder", "title"].forEach((attribute) => {
      if (!element.hasAttribute(attribute)) return;
      let originals = sourceAttributes.get(element);
      if (!originals) {
        originals = {};
        sourceAttributes.set(element, originals);
      }
      const source = Object.prototype.hasOwnProperty.call(originals, attribute)
        ? originals[attribute]
        : element.getAttribute(attribute);
      const translated = dictionaries[currentLanguage]?.[source];
      if (translated) {
        originals[attribute] = source;
        if (element.getAttribute(attribute) !== translated) element.setAttribute(attribute, translated);
      }
    });
  }

  function applyTranslations() {
    document.documentElement.lang = currentLanguage;
    document.documentElement.dir = currentLanguage === "ar" ? "rtl" : "ltr";
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) translateTextNode(node);
    document.querySelectorAll("body *").forEach((element) => {
      ["aria-label", "aria-description", "placeholder", "title"].forEach((attribute) => {
        if (!element.hasAttribute(attribute)) return;
        let originals = sourceAttributes.get(element);
        if (!originals) {
          originals = {};
          sourceAttributes.set(element, originals);
        }
        const source = Object.prototype.hasOwnProperty.call(originals, attribute)
          ? originals[attribute]
          : element.getAttribute(attribute);
        const translated = dictionaries[currentLanguage]?.[source];
        if (translated) {
          originals[attribute] = source;
          if (element.getAttribute(attribute) !== translated) element.setAttribute(attribute, translated);
        }
      });
    });
    syncLanguageControl();
  }

  function syncLanguageControl() {
    const input = document.querySelector('[data-settings-form] [name="language"]');
    if (!input) return;
    input.value = currentLanguage;
    const select = input.closest("[data-select]");
    if (!select) return;
    const selected = select.querySelector(`[role="option"][data-value="${currentLanguage}"]`);
    if (!selected) return;
    select.querySelector("[data-select-value]").textContent = languageNames[currentLanguage];
    select.querySelectorAll('[role="option"]').forEach((option) => {
      option.setAttribute("aria-selected", String(option === selected));
    });
  }

  async function setLanguage(language, { persist = false } = {}) {
    const nextLanguage = languages.includes(language) ? language : "en";
    currentLanguage = nextLanguage;
    applyTranslations();
    if (!persist) return true;
    try {
      if (!window.CrestBankCustomerAuth?.updatePreferredLanguage) {
        throw new Error("Customer language preferences are unavailable.");
      }
      await window.CrestBankCustomerAuth.updatePreferredLanguage(nextLanguage);
      try {
        localStorage.setItem("crestbank-dashboard-language", nextLanguage);
      } catch {
        // The account preference remains authoritative if local storage is unavailable.
      }
      const status = document.querySelector("[data-account-status]");
      if (status) {
        status.textContent = t("Language preference saved.");
        status.classList.add("is-visible");
        status.classList.remove("is-error");
      }
      return true;
    } catch (error) {
      const status = document.querySelector("[data-account-status]");
      if (status) {
        status.textContent = t("Could not save your language preference. Please try again.");
        status.classList.add("is-visible", "is-error");
      }
      console.error("Could not save the authenticated customer's language preference.", error);
      return false;
    }
  }

  function handleLanguageSelection(event) {
    if (event.target.matches('[data-settings-form] [name="language"]')) {
      void setLanguage(event.target.value, { persist: true });
    }
  }

  try {
    const savedLanguage = localStorage.getItem("crestbank-dashboard-language");
    if (languages.includes(savedLanguage)) currentLanguage = savedLanguage;
  } catch {
    currentLanguage = "en";
  }
  applyTranslations();
  document.addEventListener("change", handleLanguageSelection);
  observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => translateElement(node));
      if (mutation.type === "characterData") translateTextNode(mutation.target);
      if (mutation.type === "attributes") translateElement(mutation.target);
    });
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["aria-label", "aria-description", "placeholder", "title"],
    childList: true,
    subtree: true,
    characterData: true
  });

  window.CrestBankI18n = Object.freeze({
    t,
    setLanguage,
    getLanguage: () => currentLanguage,
    getLocale: () => locales[currentLanguage],
    getLanguages: () => languages.slice(),
    getLanguageNames: () => ({ ...languageNames })
  });
})();
