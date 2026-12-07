# Gregorias

Tienda y panel para vender bikinis de Gregorias. Se puede recorrer todo el pedido con el catálogo de muestra.

## Usar la tienda

- Entrá a la colección y tocá **Elegir talle** en la bikini que te guste.
- En la ficha vas a ver fotos, precio, color, descripción y los talles disponibles. Tocá **Ampliar foto** para ver los detalles de la tela. Si elegís un conjunto combinable, marcá un talle para el top y otro para la bombacha.
- Tocá **Agregar al carrito**. Ahí podés cambiar talles o cantidades y revisar el subtotal. **Pedir por WhatsApp** prepara el mensaje con una referencia, los modelos elegidos y el subtotal.

## Cargar una publicación

Tocá dos veces seguidas el ícono de **Perfil**, al lado del carrito. Iniciá sesión y elegí **Nuevo producto**. Poné nombre, precio en pesos uruguayos, descripción, color, material, cuidados y una guía de medidas si corresponde. Subí las fotos, marcá la portada, seleccioná los talles que ofrecés y poné las unidades disponibles de cada uno. Podés guardar un borrador, revisar la vista previa o publicar. Editá una publicación para cambiar un precio, ajustar el stock o archivarla.

Usá **Destacar en el banner y la colección** para incluir la portada de una publicación en el carrusel de la portada. En **Configuración** podés actualizar el WhatsApp, ocultar el catálogo de muestra y cargar las condiciones de entrega, cambios y la guía general de talles.

En **Stock** podés actualizar cantidades por talle y pieza desde el listado. En **Pedidos** podés buscar la referencia de WhatsApp y confirmar el pedido cuando lo acuerdes con la clienta. Confirmar descuenta las unidades disponibles. Los pendientes vencen a las 24 horas y mantienen el stock disponible mientras tanto.

## Desplegar en Vercel

Importá este repositorio con el preset **Other**. El archivo `vercel.json` configura `site` como carpeta pública y envía las rutas de catálogo, pedidos y administración a la función correspondiente.

La tienda comparte el catálogo, las fotos, el stock y los pedidos de Firestore entre todos los dispositivos que abren la URL publicada. En Vercel, `GREGORIAS_FIRESTORE` es un JSON con `projectId`, `audience` del proveedor de identidad de Google Cloud y `active: true` después de la importación. La función de producción se conecta con la identidad OIDC de Vercel. La vista previa de Windows usa su propia base local.

Para importar una tienda que usa Turso, conservá `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN` (o `TURSO_DATABASE_TURSO_AUTH_TOKEN`) y configurá el destino sin `active`. Con la sesión del panel abierta, visitá `/api/admin/firestore` para verificar la conexión e importar. La copia mantiene la tienda visible y pausa las escrituras durante la verificación. Después de confirmar el resultado, agregá `active: true` y volvé a desplegar para usar Firestore directamente.

Agregá `GREGORIAS_ADMIN_KEY` en **Settings → Environment Variables** con una clave aleatoria de 32 bytes en base64url. En PowerShell podés generar una y copiarla al portapapeles con este comando. Esta clave firma las sesiones del panel y sirve para ingresar cuando configurás solo esta variable.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))" | Set-Clipboard
```

Para ingresar con una contraseña más fácil de recordar, agregá `GREGORIAS_ADMIN_PASSWORD` como variable sensible de Producción y conservá `GREGORIAS_ADMIN_KEY` para firmar las sesiones. Elegí una frase de 12 a 128 caracteres, sin espacios al principio ni al final. Guardala en tu gestor de contraseñas. El cambio cierra las sesiones del panel al volver a desplegar.

Volvé a desplegar después de configurar las variables. Mientras se conecta la base, la página abre con el catálogo de muestra y el carrito por WhatsApp. El número inicial es +598 92 420 997. Podés cambiarlo en **Configuración** dentro del panel o con `GREGORIAS_WHATSAPP` en Vercel antes de habilitarlo. Si querés ofrecer pago en línea, también podés conectar Mercado Pago y configurar las entregas.

## Ejecutar en Windows

Requiere Node.js 24 o posterior. Abrí `Iniciar-Gregorias.cmd` o ejecutá `node scripts/preview.mjs` desde esta carpeta. La tienda abre en `http://127.0.0.1:4173/` y el panel en `http://127.0.0.1:4173/admin`. El simulador de ingreso funciona en la máquina local. Los cambios, imágenes y pedidos locales se guardan en `.data/`.

`npm test` comprueba la publicación, los precios, el acceso al panel, el pedido por WhatsApp y la reserva de stock. `npm run build` prepara los archivos y las migraciones para el despliegue.

## Cobros reales y lanzamiento

El modo de prueba usa precios, stock y entregas de ejemplo. El sitio en línea usa sesión de ChatGPT para el panel, D1 para catálogo y pedidos y R2 para las fotos subidas. Los datos de la vista local y los del sitio en línea son independientes.

Para habilitar la venta al público, cargá fotos y datos reales, confirmá las opciones de entrega y configurá el contacto y las condiciones de venta. El panel y las rutas de escritura requieren la cuenta indicada en `GREGORIAS_ADMIN_EMAIL`. El enlace de la tienda debe admitir visitantes y las notificaciones de Mercado Pago. [Defensa del Consumidor de Uruguay](https://www.gub.uy/ministerio-economia-finanzas/defensa-del-consumidor)

Configurá `STORE_ORIGIN` con el origen HTTPS de la tienda y guardá `MERCADO_PAGO_ACCESS_TOKEN` y `MERCADO_PAGO_WEBHOOK_SECRET` como secretos de Sites. En Mercado Pago, configurá notificaciones de pago al endpoint `/api/payments/mercado-pago`. Usá `LIVE_CHECKOUT=1` en un entorno de pruebas de la cuenta para validar la ida al proveedor, el regreso y las notificaciones, antes de activar credenciales de producción. [Crear una preferencia de Checkout Pro](https://www.mercadopago.com.uy/developers/es/reference/online-payments/checkout-pro-preferences/create-preference/post) · [Configurar notificaciones](https://www.mercadopago.com.uy/developers/es/docs/checkout-pro-orders/resources/notifications/webhooks)

## Imágenes ilustrativas

Los JPG de muestra se generaron con la herramienta integrada ImageGen. Estos fueron los prompts.

- `site/assets/campaign.jpg` — Use case: photorealistic-natural. Create the editorial campaign hero photograph for a boutique Uruguayan swimwear brand's online shop. It is an overhead fashion still life on a diagonally draped ivory linen towel on warm-toned travertine near the Atlantic coast. A single cream-yellow triangle bikini with small rich chocolate polka dots, chocolate piping and adjustable chocolate ties, styled as a two-piece set, is the central focus. A pair of dark tortoiseshell sunglasses and edge of a raffia bag frame the upper corners, subtle and secondary. Hard warm afternoon light, natural cast shadows, believable fine fabric and stitching, beautiful glossy editorial color, sophisticated art direction. Medium close wide landscape 3:2 image with both top and bottom near the center, leaving enough natural margins for a centered responsive crop. No text, no logo, no watermark, no border, no people. One refined magazine campaign shot.
- `site/assets/mimosa.jpg` — Use case: product-mockup. One portrait 4:5 editorial ecommerce sample image for the Gregorias summer swimwear collection. Overhead flat lay of pale buttery yellow bikini top and bottom, small regular chocolate brown polka dots and chocolate brown piping and adjustable long ties, on loosely folded cream linen. Both garment pieces fully visible and centered, top arranged above the bottom, ties loosely curved with adequate crop margins. Luxury independent swimwear lookbook art direction, clean subtle shadows with warm natural daylight, distinct real textile fibers, realistic fit construction. No text, no labels, no branding, no watermark, no other products, no models.
- `site/assets/safira.jpg` — Use case: product-mockup. One portrait 4:5 editorial ecommerce sample image for the Gregorias summer swimwear collection. Overhead flat lay of detailed bronze and chocolate leopard print sequin triangle bikini top and matching bottom with cocoa ties, on warm pale limestone. Subtle highlights on the sequins. Both garment pieces fully visible and centered, top arranged above the bottom, ties loosely curved with adequate crop margins. Luxury independent swimwear lookbook art direction, clean subtle shadows with warm natural daylight, distinct real textile fibers, realistic fit construction. No text, no labels, no branding, no watermark, no other products, no models.
- `site/assets/verde.jpg` — Use case: product-mockup. One portrait 4:5 editorial ecommerce sample image for the Gregorias summer swimwear collection. Overhead flat lay of rich emerald green triangle bikini top and matching bottom with contrast pale lime piping and straps, on a neutral natural flax linen backdrop. Both garment pieces fully visible and centered, top arranged above the bottom, ties loosely curved with adequate crop margins. Luxury independent swimwear lookbook art direction, clean subtle shadows with warm natural daylight, distinct real textile fibers, realistic fit construction. No text, no labels, no branding, no watermark, no other products, no models.
- `site/assets/rayas.jpg` — Use case: product-mockup. One portrait 4:5 editorial ecommerce sample image for the Gregorias summer swimwear collection. Overhead flat lay of bright red and dusty sky blue vertical striped triangle bikini top and bottom with red piping and ties, on a textured light cream woven towel. Both garment pieces fully visible and centered, top arranged above the bottom, ties loosely curved with adequate crop margins. Luxury independent swimwear lookbook art direction, clean subtle shadows with warm natural daylight, distinct real textile fibers, realistic fit construction. No text, no labels, no branding, no watermark, no other products, no models.
# GregoriasApp
