/** Rutas de la aplicacion. Se usan en el router y en los links (nunca strings sueltos). */
export const ROUTES = {
  home: '/',
  menu: '/menu',
  business: '/empresas',
  howToOrder: '/como-hacer-tu-pedido',
  adminHomeContent: '/admin/contenido-inicio',
  customCake: '/crea-tu-torta',
  specialCake: '/tortas/diseno-especial',
  menuMode: (mode: 'STANDARD' | 'CUSTOM' | 'SEMI_CUSTOM' | 'ADVANCED') =>
    mode === 'STANDARD'
      ? '/menu?modo=STANDARD'
      : mode === 'ADVANCED'
        ? '/empresas'
        : '/crea-tu-torta',
  product: (slug = ':slug') => `/menu/${slug}`,
  builder: '/arma-tu-bowl',
  cake: (slug = ':slug') => `/tortas/${slug}`,
  cakePreview: (token = ':token') => `/vista-3d/${token}`,
  cakeAr: '/experiencia-ar',
  digitalExperiences: '/experiencias-digitales',
  navidadCard: '/experiencias/navidad',
  navidadCardQr: '/experiencias/navidad-qr/imagen',
  fabianCommunion: '/experiencias/primera-comunion/fabian.html',
  experienceDemo: '/experiencias/renzo',
  experienceDemoQr: '/experiencias/renzo-qr',
  designRequests: '/cuenta/disenos',
  legacyDesignRequests: '/mis-disenos',
  plans: '/planes',
  coverage: '/cobertura',
  branches: '/locales',
  diningTable: (token = ':token') => `/mesa/${token}`,
  faq: '/preguntas-frecuentes',
  complaints: '/libro-de-reclamaciones',
  privacy: '/privacidad',
  terms: '/terminos',
  cookies: '/cookies',
  /**
   * Publica a proposito: Google Play y App Store exigen una URL donde se pueda
   * pedir la baja de la cuenta sin instalar la aplicacion.
   */
  deleteAccount: '/eliminar-cuenta',

  login: '/ingresar',
  register: '/crear-cuenta',
  forgotPassword: '/recuperar-clave',
  resetPassword: '/restablecer-clave',
  mobileResetPassword: '/restablecer-clave/movil',

  cart: '/carrito',
  checkout: '/checkout',
  culqiCheckout: '/checkout/culqi',
  checkoutSuccess: '/checkout/confirmacion',
  guestOrderDetail: (orderNumber = ':orderNumber') => `/checkout/pedido/${orderNumber}`,
  /** Solo desarrollo: reemplaza a la pasarela mientras no haya claves reales. */
  paymentSimulator: '/checkout/simulador',

  account: '/cuenta',
  accountNotifications: '/cuenta/notificaciones',
  accountOrders: '/cuenta/pedidos',
  accountOrderDetail: (id: string | number = ':id') => `/cuenta/pedidos/${id}`,
  accountAddresses: '/cuenta/direcciones',
  accountWallet: '/cuenta/saldo',
  accountSubscriptions: '/cuenta/suscripciones',
  accountFavorites: '/cuenta/favoritos',
  accountSavedBowls: '/cuenta/bowls-guardados',
  accountReviews: '/cuenta/opiniones',
  accountProfile: '/cuenta/perfil',

  admin: '/admin',
  adminDashboard: '/admin/resumen',
  adminOrders: '/admin/pedidos',
  adminCash: '/admin/caja',
  adminDirectPayments: '/admin/pagos-directos',
  adminCommunications: '/admin/comunicaciones',
  adminPos: '/admin/punto-venta',
  adminDining: '/admin/salon',
  adminKitchen: '/admin/cocina',
  adminCakes: '/admin/tortas',
  adminDelivery: '/admin/reparto',
  adminInventory: '/admin/inventario',
  adminProcurement: '/admin/compras',
  adminTeams: '/admin/equipos',
  adminCatalog: '/admin/catalogo',
  adminCakeThemes: '/admin/empresas',
  legacyAdminCakeThemes: '/admin/catalogo/disenos',
  adminBuilder: '/admin/constructor',
  adminMedia: '/admin/medios',
  adminCoupons: '/admin/cupones',
  adminPlans: '/admin/planes',
  adminLegacyPlans: '/admin/recargas',
  adminCoverage: '/admin/cobertura',
  adminUsers: '/admin/usuarios',
  adminCustomers: '/admin/clientes',
  adminRoles: '/admin/roles',
  adminComplaints: '/admin/reclamaciones',
  /** Bitacora de cambios sensibles. Es la pantalla que da destino a `audit.read`. */
  adminAudit: '/admin/bitacora',
  adminBusiness: '/admin/configuracion-negocio',
  adminDesign: '/admin/sistema-diseno',
  adminNotifications: '/admin/notificaciones',
} as const;

export const COOKIE_PREFERENCES_ID = 'preferencias-de-cookies';
