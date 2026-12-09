/* Textos de la app en castellano e inglés. Para cambiar una frase, cámbiala aquí. */
(function (root) {
  'use strict';
  var TB = root.TB = root.TB || {};

  var STR = {
    es: {
      title: '{app} · Restaurantes de confianza',
      'lang.group': 'Idioma',
      install: 'Instalar', tip: 'Invítame a una caña', tipDetail: '¿Te ha servido? Invítame a una caña',
      'search.ph': 'Restaurante, ciudad o provincia', 'search.aria': 'Buscar', clear: 'Borrar búsqueda', near: 'Cerca de mí',
      demo: 'Datos de ejemplo. Conecta tu Google Sheet en js/config.js.', demoPreview: ' En esta vista previa no carga el mapa de calles; en tu web publicada, sí.',
      'sort.rel': 'Recomendados', 'sort.near': 'Más cerca', 'sort.new': 'Novedades', 'sort.az': 'A–Z', sortLabel: 'Ordenar',
      suggest: 'Sugerir un sitio', mapFail: 'No se pudo cargar el mapa. La lista sigue funcionando.', canarias: 'Canarias',
      'welcome.title': 'Explora {n} sitios fiables', 'welcome.more': 'más de {n}', 'welcome.sub': 'Recomendados por gente con buen paladar',
      'welcome.locate': 'Usar mi ubicación actual', 'welcome.or': 'O busca por provincia:', all: 'Todas',
      'tab.map': 'Mapa', 'tab.list': 'Lista', 'tab.favs': 'Favoritos',
      favAdd: 'Guardar en favoritos', favRemove: 'Quitar de favoritos', close: 'Cerrar',
      openMaps: 'Abrir en Google Maps', openMapsShort: 'Abrir Maps', web: 'Web', noWeb: 'Sin web', share: 'Compartir', 'share.copy': 'Copiar enlace', 'share.more': 'Más opciones', seeOnMap: 'Ver en mapa',
      report: '¿Ha cerrado o hay algún dato mal? Avísame',
      whyGo: 'Por qué ir', whatToOrder: 'Qué pedir', recBy: 'Recomendado por {who}', tried: 'Probado por {owner}', checked: 'Comprobado en {date}',
      'book.recomendada': 'Reserva recomendada', 'book.imprescindible': 'Imprescindible reservar', 'book.no': 'No aceptan reservas',
      isNew: 'Nuevo', noPin: 'Ubicación pendiente', noDrinks: 'sin bebida', away: 'a {d}', priceTitle: 'Precio medio por persona, sin bebida',
      provTitle: 'Elige provincia', listsTitle: 'Listas especiales', listsSub: 'Fuera de España y paradas de carretera', provFilter: 'Filtrar provincias', places: '{n} sitios', place: '{n} sitio', noMatches: 'Sin coincidencias',
      'chip.all': 'Todos', 'chip.prov': 'Provincia', 'chip.spain': 'España', 'chip.lists': 'Listas especiales', 'chip.road': 'Carretera', 'chip.favs': 'Favoritos', 'chip.new': 'Novedades',
      'chip.bbox': 'Zona del mapa', 'chip.tried': 'Probados', 'chip.triedTitle': 'Sitios que ha probado {owner}',
      inScope: ' en {x}', 'empty.favsT': 'Aún no tienes favoritos', 'empty.favsD': 'Toca el corazón en cualquier sitio y aparecerá aquí, también sin conexión. Se guardan en este dispositivo.',
      'empty.T': 'No hay sitios con esos filtros', 'empty.D': 'Prueba a quitar algún filtro o busca en otra provincia.', 'empty.btn': 'Quitar filtros',
      'load.T': 'No se pudo cargar la lista', 'load.D': 'Comprueba tu conexión y vuelve a intentarlo.',
      'toast.saved': 'Guardado en favoritos', 'toast.removed': 'Quitado de favoritos', 'toast.copied': 'Enlace copiado',
      'toast.locating': 'Buscando tu ubicación…', 'toast.noLoc': 'No he podido ubicarte. Prueba otra vez en un momento.',
      'toast.geoDenied': 'La ubicación está bloqueada para esta web. Actívala en los ajustes del navegador.',
      'list.featured': 'Una selección de toda España que cambia cada día. Elige una provincia o usa tu ubicación para ver la lista completa.',
      'list.more': 'Se muestran los {n} primeros de {total}. Elige una provincia o usa tu ubicación para verlos todos.',
      'list.near': 'Se muestran los {n} más cercanos. Para ver más, elige una provincia o pulsa «Buscar en esta zona» en el mapa.',
      'cerca.titulo': 'Cerca de {lugar}', 'cerca.sub': 'Los {n} más cercanos, con la distancia desde {lugar}.',
      'cerca.subTodo': 'Todo lo que hay a menos de {km} km, con la distancia desde {lugar}.', 'cerca.nada': 'Nada en {lugar} todavía',
      'cerca.nadaSub': 'Pero hay {total} a menos de {km} km. Estos son los más cercanos:', 'cerca.nadaPocos': 'Pero hay {total} a menos de {km} km:',
      'cerca.nadaUno': 'Pero hay uno a menos de {km} km:', 'cerca.sugerir': '¿Conoces alguno en {lugar}? Sugiérelo',
      'lista.ver': 'Ver la lista «{x}»', 'about.pines': 'En el mapa, los pines azules son de la lista de España y los negros con dorado, de las listas especiales (con un coche, las paradas de carretera).',
      'cerca.count': '{n} cerca', 'cerca.countSolo': 'cerca de {lugar}', 'cerca.desde': 'A {d} de {lugar}',
      nearCount: 'más cerca de ti', loading: 'Cargando…', bubble: '{n} sitios en {p}. Ver la provincia',
      'toast.limit': 'Has consultado muchas zonas seguidas. Espera un rato y vuelve a probar.',
      'toast.zoomIn': 'Acerca un poco más el mapa para buscar en esta zona.',
      'toast.loadErr': 'No se ha podido cargar. Revisa la conexión.', 'toast.notFound': 'Este sitio ya no está en la guía.',
      'near.title': 'Cerca de ti', 'near.all': 'Ver todos por cercanía', 'near.cta': 'Ver primero lo más cerca de ti',
      'toast.noGeo': 'Tu navegador no permite ubicarte', 'toast.nearest': 'El más cercano está a {d}', 'toast.located': 'Ubicado',
      'pill.area': 'Buscar en esta zona', 'pill.list': 'Ver {n} en lista', searchFor: 'Buscar «{q}»',
      updatedToday: 'Lista actualizada hoy', offline: 'Sin conexión: mostrando la última lista guardada',
      opinar: 'Opinar sobre la beta', 'opinar.corto': 'Opinar', 'opinion.titulo': '¿Qué te parece TabiBite?', 'opinion.que': 'En una palabra',
      'opinion.encanta': 'Me encanta', 'opinion.gusta': 'Me gusta', 'opinion.regular': 'Regular', 'opinion.noconvence': 'No me convence',
      'opinion.mensaje': '¿Qué mejorarías? ¿Qué has echado en falta?', 'opinion.ph': 'Lo que se te ocurra: algo que no entiendes, que falla o que echas de menos…',
      'opinion.falta': 'Elige qué te parece o escríbeme algo.', 'opinion.card': 'Estás probando la beta de TabiBite. Cuando quieras, cuéntame qué mejorarías.',
      pend: 'Pendiente', pendFicha: 'Pendiente: está en mi lista «Quiero ir».', suggestShort: 'Sugerir', 'empty.sugerir': '¿No está? Sugiérelo', 'empty.qT': 'No encuentro «{q}»', 'empty.qD': 'Puede que aún no esté en la lista. Si lo conoces y merece la pena, sugiérelo.', 'aviso.otroSitio': '¿Quieres recomendar otro sitio?', 'aviso.irNuevo': 'Sugerir un sitio nuevo',
      'aviso.tituloFicha': 'Avisar de un cambio', 'aviso.tituloNuevo': 'Sugerir un sitio', 'aviso.que': '¿Qué pasa?',
      'aviso.cerrado': 'Ha cerrado', 'aviso.abierto': 'Sigue abierto', 'aviso.dato': 'Hay un dato mal', 'aviso.sugerencia': 'Sugerencia',
      'aviso.nombre': 'Nombre del sitio', 'aviso.localidad': 'Pueblo o ciudad', 'aviso.enlace': 'Enlace de Google Maps o web (opcional)',
      'aviso.mensaje': 'Cuéntame', 'aviso.mensajeOpc': 'Cuéntame más (opcional)', 'aviso.mensajeNuevo': '¿Por qué merece la pena? ¿Qué pedir?',
      'aviso.phFicha': 'Lo que sepas: desde cuándo, qué ha cambiado…', 'aviso.phNuevo': 'Qué pedir, cuándo ir, a quién se lo recomendarías…',
      'aviso.contacto': 'Tu email o @ (opcional)', 'aviso.privacidad': 'Solo lo usaré para responderte.',
      'aviso.enviar': 'Enviar', 'aviso.enviando': 'Enviando…', 'aviso.gracias': '¡Gracias! Me llega directamente y lo reviso.',
      'aviso.faltaTipo': 'Elige qué pasa.', 'aviso.faltaMensaje': 'Cuéntame un poco más.', 'aviso.faltaNuevo': 'Pon el nombre del sitio y el pueblo o ciudad.',
      'aviso.limite': 'Has mandado muchos avisos seguidos. Prueba dentro de un rato.', 'aviso.fallo': 'No se ha podido enviar. Inténtalo de nuevo en un momento.',
      'aviso.porEmail': 'Mándamelo por email', 'aviso.correoAbierto': 'Se ha abierto tu correo con el aviso escrito: solo tienes que enviarlo.',
      'aviso.sinPortero': 'En esta versión de prueba el formulario todavía no envía. Funcionará en la web definitiva.',
      shareText: '{name} ({where}), en la lista de {owner}',
      'about.title': 'Sobre la guía', home: 'Inicio: todo el mapa', 'about.isT': 'Qué es (y qué no)', 'about.is': 'No es una guía de críticos ni un ranking. Es la libreta de mucha gente con buen paladar: cada sitio está porque alguien de confianza comió allí y salió contento.', 'about.helpD': 'Dímelo desde la ficha del sitio o con «Sugerir».',
      'about.what': 'Llevo años apuntando dónde se come bien. Empezó con los sitios que me recomendabais por X y acabó siendo una lista de miles en Google Maps. Cuando los enlaces de Google empezaron a fallar, decidí darle casa propia. Esto es TabiBite.',
      'about.whyT': '¿Por qué TabiBite?',
      'about.why': 'Junta mis dos pasiones, viajar y comer: tabi es «viaje» en japonés y bite, «mordisco» en inglés. Cuando viajo, organizo el viaje alrededor de dónde voy a comer. Esta guía está para ayudarte a hacer lo mismo.',
      'about.howT': 'Cómo entra un sitio',
      'about.how1': 'Me lo recomienda alguien que ha comido allí.', 'about.how2': 'Lo reviso antes de añadirlo.',
      'about.how3': 'Si cierra o baja el nivel, sale.', 'about.how4': 'Ningún restaurante paga por aparecer.',
      'about.whoT': 'Quién está detrás', 'about.who': 'Fotos de platos, recetas y reseñas de restaurantes en X.',
      'about.helpT': '¿Falta algo o algo ha cambiado?', 'about.thanks': 'Gracias a las {n} personas que ya han recomendado sitios.',
      'about.stats': '{n} sitios en {p} provincias{extra}.', 'about.andPT': ', Portugal', 'about.andIT': ' e Italia',
      'about.beta': 'Es una versión nueva: si algo falla, avísame desde la ficha del restaurante.',
      'about.small': 'Mapa: © OpenStreetMap y Protomaps. Límites provinciales: IGN. Pueblos y ciudades: GeoNames. Sin cookies: tus favoritos se guardan solo en este dispositivo.',
      'ios.title': 'Añádela a tu pantalla de inicio', 'ios.1': 'Pulsa Compartir en la barra de Safari.', 'ios.2': 'Elige «Añadir a pantalla de inicio».', 'ios.3': 'Pulsa Añadir. Se abrirá como una app, sin barra del navegador.',
      'coll.espana': 'España', 'coll.carretera': 'Paradas de carretera', 'coll.carretera.short': 'Carretera', 'coll.portugal': 'Portugal', 'coll.italia': 'Italia',
      collSites: '{n} sitios', youAreHere: 'Tu ubicación'
    },
    en: {
      title: '{app} · Trusted restaurants',
      'lang.group': 'Language',
      install: 'Install', tip: 'Buy me a caña', tipDetail: 'Found it useful? Buy me a caña',
      'search.ph': 'Restaurant, city or province', 'search.aria': 'Search', clear: 'Clear search', near: 'Near me',
      demo: 'Sample data. Connect your Google Sheet in js/config.js.', demoPreview: ' Street maps don’t load in this preview; they will on your live site.',
      'sort.rel': 'Recommended', 'sort.near': 'Nearest', 'sort.new': 'Newest', 'sort.az': 'A–Z', sortLabel: 'Sort',
      suggest: 'Suggest a place', mapFail: 'The map couldn’t load. The list still works.', canarias: 'Canarias',
      'welcome.title': 'Explore {n} trusted places', 'welcome.more': 'over {n}', 'welcome.sub': 'Recommended by people with good taste',
      'welcome.locate': 'Use my current location', 'welcome.or': 'Or browse by province:', all: 'All',
      'tab.map': 'Map', 'tab.list': 'List', 'tab.favs': 'Saved',
      favAdd: 'Save', favRemove: 'Remove from saved', close: 'Close',
      openMaps: 'Open in Google Maps', openMapsShort: 'Open Maps', web: 'Website', noWeb: 'No website', share: 'Share', 'share.copy': 'Copy link', 'share.more': 'More options', seeOnMap: 'See on map',
      report: 'Closed, or something wrong? Let me know',
      whyGo: 'Why go', whatToOrder: 'What to order', recBy: 'Recommended by {who}', tried: 'Tried by {owner}', checked: 'Last checked {date}',
      'book.recomendada': 'Booking advised', 'book.imprescindible': 'Booking essential', 'book.no': 'No bookings',
      isNew: 'New', noPin: 'Location pending', noDrinks: 'without drinks', away: '{d} away', priceTitle: 'Average price per person, without drinks',
      provTitle: 'Choose a province', listsTitle: 'Special lists', listsSub: 'Outside Spain and road stops', provFilter: 'Filter provinces', places: '{n} places', place: '{n} place', noMatches: 'No matches',
      'chip.all': 'All', 'chip.prov': 'Province', 'chip.spain': 'Spain', 'chip.lists': 'Special lists', 'chip.road': 'Road stops', 'chip.favs': 'Saved', 'chip.new': 'New',
      'chip.bbox': 'Map area', 'chip.tried': 'Tried', 'chip.triedTitle': 'Places {owner} has tried',
      inScope: ' in {x}', 'empty.favsT': 'Nothing saved yet', 'empty.favsD': 'Tap the heart on any place and it will show up here, even offline. They’re saved on this device.',
      'empty.T': 'No places match these filters', 'empty.D': 'Try removing a filter or searching another province.', 'empty.btn': 'Clear filters',
      'load.T': 'The list couldn’t load', 'load.D': 'Check your connection and try again.',
      'toast.saved': 'Saved', 'toast.removed': 'Removed from saved', 'toast.copied': 'Link copied',
      'toast.locating': 'Finding your location…', 'toast.noLoc': 'Couldn’t get your location. Try again in a moment.',
      'toast.geoDenied': 'Location is blocked for this site. Turn it on in your browser settings.',
      'list.featured': 'A daily selection from all over Spain. Pick a province or use your location to see the full list.',
      'list.more': 'Showing the first {n} of {total}. Pick a province or use your location to see them all.',
      'list.near': 'Showing the {n} nearest. To see more, pick a province or tap “Search this area” on the map.',
      'cerca.titulo': 'Near {lugar}', 'cerca.sub': 'The {n} nearest, with the distance from {lugar}.',
      'cerca.subTodo': 'Everything within {km} km, with the distance from {lugar}.', 'cerca.nada': 'Nothing in {lugar} yet',
      'cerca.nadaSub': 'But there are {total} within {km} km. These are the nearest:', 'cerca.nadaPocos': 'But there are {total} within {km} km:',
      'cerca.nadaUno': 'But there’s one within {km} km:', 'cerca.sugerir': 'Know a good one in {lugar}? Suggest it',
      'lista.ver': 'See the “{x}” list', 'about.pines': 'On the map, blue pins are from the Spain list and black-and-gold ones from the special lists (with a car, the road stops).',
      'cerca.count': '{n} nearby', 'cerca.countSolo': 'near {lugar}', 'cerca.desde': '{d} from {lugar}',
      nearCount: 'nearest to you', loading: 'Loading…', bubble: '{n} places in {p}. Open province',
      'toast.limit': 'You’ve looked at a lot of areas in a row. Please wait a while and try again.',
      'toast.zoomIn': 'Zoom in a little more to search this area.',
      'toast.loadErr': 'Couldn’t load. Check your connection.', 'toast.notFound': 'This place is no longer in the guide.',
      'near.title': 'Near you', 'near.all': 'See all by distance', 'near.cta': 'Show what’s nearest first',
      'toast.noGeo': 'Your browser can’t share your location', 'toast.nearest': 'The nearest is {d} away', 'toast.located': 'Located',
      'pill.area': 'Search this area', 'pill.list': 'See {n} in list', searchFor: 'Search “{q}”',
      updatedToday: 'List updated today', offline: 'Offline: showing the last saved list',
      opinar: 'Give feedback on the beta', 'opinar.corto': 'Feedback', 'opinion.titulo': 'What do you think of TabiBite?', 'opinion.que': 'In a word',
      'opinion.encanta': 'Love it', 'opinion.gusta': 'Like it', 'opinion.regular': 'It’s OK', 'opinion.noconvence': 'Not for me',
      'opinion.mensaje': 'What would you improve? What did you miss?', 'opinion.ph': 'Anything: something unclear, broken or missing…',
      'opinion.falta': 'Pick an option or write me something.', 'opinion.card': 'You’re testing the TabiBite beta. Whenever you like, tell me what you’d improve.',
      pend: 'To try', pendFicha: 'On my to-try list.', suggestShort: 'Suggest', 'empty.sugerir': 'Not here? Suggest it', 'empty.qT': 'Can’t find “{q}”', 'empty.qD': 'It may not be on the list yet. If you know it and it’s worth it, suggest it.', 'aviso.otroSitio': 'Want to recommend another place?', 'aviso.irNuevo': 'Suggest a new place',
      'aviso.tituloFicha': 'Report a change', 'aviso.tituloNuevo': 'Suggest a place', 'aviso.que': 'What’s happened?',
      'aviso.cerrado': 'It’s closed', 'aviso.abierto': 'It’s still open', 'aviso.dato': 'Something’s wrong', 'aviso.sugerencia': 'Suggestion',
      'aviso.nombre': 'Name of the place', 'aviso.localidad': 'Town or city', 'aviso.enlace': 'Google Maps or website link (optional)',
      'aviso.mensaje': 'Tell me', 'aviso.mensajeOpc': 'Tell me more (optional)', 'aviso.mensajeNuevo': 'Why is it worth it? What should people order?',
      'aviso.phFicha': 'Whatever you know: since when, what changed…', 'aviso.phNuevo': 'What to order, when to go, who would love it…',
      'aviso.contacto': 'Your email or @ (optional)', 'aviso.privacidad': 'I’ll only use it to reply to you.',
      'aviso.enviar': 'Send', 'aviso.enviando': 'Sending…', 'aviso.gracias': 'Thanks! It comes straight to me and I’ll check it.',
      'aviso.faltaTipo': 'Pick what’s happened.', 'aviso.faltaMensaje': 'Tell me a bit more.', 'aviso.faltaNuevo': 'Add the name of the place and the town or city.',
      'aviso.limite': 'You’ve sent a lot of messages in a row. Try again in a while.', 'aviso.fallo': 'Couldn’t send it. Please try again in a moment.',
      'aviso.porEmail': 'Email it to me', 'aviso.correoAbierto': 'Your email app opened with the message ready: just send it.',
      'aviso.sinPortero': 'In this test version the form doesn’t send yet. It will work on the final site.',
      shareText: '{name} ({where}), on {owner}’s list',
      'about.title': 'About the guide', home: 'Home: the whole map', 'about.isT': 'What it is (and isn’t)', 'about.is': 'It isn’t a critics’ guide or a ranking. It’s the notebook of a lot of people with good taste: every place is here because someone I trust ate there and left happy.', 'about.helpD': 'Tell me from the place’s page or with “Suggest”.',
      'about.what': 'I’ve spent years noting down where to eat well. It started with places you recommended to me on X and grew into a Google Maps list of thousands. When Google’s links kept breaking, I gave it a home of its own. This is TabiBite.',
      'about.whyT': 'Why TabiBite?',
      'about.why': 'It brings together my two passions, travel and food: tabi is Japanese for journey, and a bite is, well, a bite. When I travel, I plan the trip around where I’m going to eat. This guide is here to help you do the same.',
      'about.howT': 'How a place gets in',
      'about.how1': 'Someone who has eaten there recommends it to me.', 'about.how2': 'I check it before adding it.',
      'about.how3': 'If it closes or goes downhill, it’s removed.', 'about.how4': 'No restaurant pays to be listed.',
      'about.whoT': 'Who’s behind it', 'about.who': 'Food photos, recipes and restaurant reviews on X.',
      'about.helpT': 'Something missing or changed?', 'about.thanks': 'Thanks to the {n} people who have already recommended places.',
      'about.stats': '{n} places in {p} Spanish provinces{extra}.', 'about.andPT': ', Portugal', 'about.andIT': ' and Italy',
      'about.beta': 'This is a new version: if something breaks, let me know from any restaurant page.',
      'about.small': 'Map: © OpenStreetMap and Protomaps. Province borders: IGN. Towns and cities: GeoNames. No cookies: your saved places stay on this device.',
      'ios.title': 'Add it to your home screen', 'ios.1': 'Tap Share in Safari’s toolbar.', 'ios.2': 'Choose “Add to Home Screen”.', 'ios.3': 'Tap Add. It opens like an app, without the browser bar.',
      'coll.espana': 'Spain', 'coll.carretera': 'Road stops', 'coll.carretera.short': 'Road stops', 'coll.portugal': 'Portugal', 'coll.italia': 'Italy',
      collSites: '{n} places', youAreHere: 'Your location'
    }
  };

  // Categorías habituales traducidas. Las que no estén aquí se muestran tal cual.
  var CATS_EN = {
    'tapas': 'Tapas', 'tradicional': 'Traditional', 'vegetariana': 'Vegetarian', 'vegana': 'Vegan', 'vinos': 'Wine', 'vino': 'Wine', 'pintxos': 'Pintxos', 'pinchos': 'Pintxos',
    'arroces': 'Rice dishes', 'arroz': 'Rice dishes', 'paella': 'Paella', 'marisco': 'Seafood', 'pescado': 'Fish', 'vermut': 'Vermouth',
    'tortilla': 'Tortilla', 'cocina de mercado': 'Market cuisine', 'moderna': 'Modern', 'creativa': 'Creative', 'guisos': 'Stews',
    'asador': 'Grill house', 'brasa': 'Charcoal grill', 'carne': 'Meat', 'desayunos': 'Breakfast', 'croquetas': 'Croquettes',
    'fritura': 'Fried fish', 'chacinas': 'Cured meats', 'sidreria': 'Cider house', 'mercado': 'Market', 'bocadillos': 'Sandwiches',
    'dulces': 'Sweets', 'pasteleria': 'Pastry', 'heladeria': 'Ice cream', 'manchega': 'La Mancha cuisine', 'fabada': 'Fabada',
    'cochinillo': 'Roast suckling pig', 'tasca': 'Tavern', 'taberna': 'Tavern', 'bar': 'Bar', 'cafe': 'Café', 'cerveceria': 'Beer bar',
    'asiatico': 'Asian', 'asiaticos': 'Asian', 'japones': 'Japanese', 'italiano': 'Italian', 'mexicano': 'Mexican', 'burgers': 'Burgers',
    'hamburguesas': 'Burgers', 'pizza': 'Pizza', 'trattoria': 'Trattoria', 'menu del dia': 'Set lunch menu', 'vegetariano': 'Vegetarian',
    'sin gluten': 'Gluten-free', 'terraza': 'Terrace', 'casa de comidas': 'Home cooking',
    'alta cocina': 'Fine dining', 'cocina de autor': 'Chef’s cuisine', 'fusion': 'Fusion', 'pescado y marisco': 'Fish & seafood',
    'carnes y brasa': 'Grill & meat', 'mediterranea': 'Mediterranean', 'desayunos y cafes': 'Breakfast & cafés',
    'portuguesa': 'Portuguese', 'italiana': 'Italian', 'asiatica': 'Asian', 'latinoamericana': 'Latin American', 'francesa': 'French',
    'burgers y bocadillos': 'Burgers & sandwiches', 'chiringuito': 'Beach bar', 'tienda': 'Food shop', 'internacional': 'International',
    'cocteleria': 'Cocktails', 'fusion': 'Fusion'
  };

  function detect() {
    var saved = null;
    try { saved = localStorage.getItem('tb_lang'); } catch (e) { /* sin almacenamiento */ }
    if (saved === 'es' || saved === 'en') return saved;
    var nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    var def = (TB.CONFIG && TB.CONFIG.defaultLang) || 'es';
    if (/^es|^ca|^gl|^eu/i.test(nav)) return 'es';
    return nav ? 'en' : def;
  }
  TB.lang = detect();

  TB.t = function (key, vars) {
    var s = (STR[TB.lang] && STR[TB.lang][key]) || STR.es[key] || key;
    var C = TB.CONFIG || {};
    var all = Object.assign({ app: C.appName || '', owner: C.owner || '' }, vars || {});
    return s.replace(/\{(\w+)\}/g, function (m, k) { return all[k] != null ? all[k] : m; });
  };
  TB.tCat = function (c) {
    if (TB.lang !== 'en') return c;
    return CATS_EN[TB.norm ? TB.norm(c) : c.toLowerCase()] || c;
  };
  TB.setLang = function (l) {
    TB.lang = l === 'en' ? 'en' : 'es';
    try { localStorage.setItem('tb_lang', TB.lang); } catch (e) { /* sin almacenamiento */ }
    TB.applyStatic();
  };
  // Pinta los textos fijos del HTML: data-i18n (texto), data-i18n-ph (placeholder), data-i18n-aria, data-i18n-title
  TB.applyStatic = function () {
    document.documentElement.lang = TB.lang;
    document.title = TB.t('title');
    document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = TB.t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach(function (el) { el.placeholder = TB.t(el.dataset.i18nPh); });
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) { el.setAttribute('aria-label', TB.t(el.dataset.i18nAria)); });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) { el.title = TB.t(el.dataset.i18nTitle); });
  };
  TB.STRINGS = STR;
})(typeof window !== 'undefined' ? window : globalThis);
