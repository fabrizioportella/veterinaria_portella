# Veterinaria Portella

Sistema local de gestión veterinaria para PC servidor. Corre en el navegador de la misma red (LAN).

## Requisitos

- Windows (o cualquier OS con Node.js)
- Node.js 22.16+ (LTS; necesario para SQLite integrado y respaldos consistentes)
- PC recomendada: Core i5 / 8 GB RAM / disco local (SQLite)

## Instalación (una vez)

```bash
cd veterinaria_portella
npm install
```

La compilación y el inicio (`npm run build`, `npm start`) no cargan datos de prueba.
Solo ejecuta `npm run db:seed` si quieres cargar explícitamente usuarios, clientes,
mascotas y citas de demostración en una base vacía. No ejecutes ese comando sobre
una base clínica existente.

## Uso diario en el servidor

```bash
npm run build
npm start
```

Abre en el propio servidor:

- http://localhost:3000

Desde otras PCs/celulares de la misma red WiFi/LAN:

1. En el servidor, averigua la IP local (`ipconfig` → IPv4, ej. `192.168.1.20`)
2. Abre en el navegador: `http://192.168.1.20:3000`
3. Si no abre, permite el puerto **3000** en el Firewall de Windows

> Requiere **Node.js 22+** (usa SQLite integrado de Node, sin instalar MySQL).

## Módulos

- **Login**: acceso con usuario/contraseña
- **Inicio**: resumen del día, citas y pendientes
- **Clientes**: dueños, contacto y datos fiscales opcionales de DNI/RUC
- **Mascotas**: pacientes vinculados a clientes
- **Calendario**: citas mensuales y por día
- **Historial clínico**: consultas, vacunas, tratamientos
- **Pendientes**: tareas y recordatorios
- **Facturación**: catálogo y registro interno de ventas; la emisión electrónica SUNAT no está habilitada
- **Inventario**: productos, existencias y movimientos de stock
- **Configuración tributaria**: perfiles de emisor y series de prueba/configuración; no dispara envíos

### Usuarios de demostración

Estos accesos se crean únicamente al ejecutar `npm run db:seed` en una base vacía.
No se crean automáticamente durante el build ni al iniciar la aplicación.

| Rol | Usuario | Contraseña |
| --- | --- | --- |
| Administrador | `admin` | `admin123` |
| Veterinario | `veterinario` | `vet123` |
| Asistente | `asistente` | `asis123` |

El administrador puede crear más usuarios en **Usuarios**.

### Permisos por rol

| Acción | Admin | Veterinario | Asistente |
| --- | --- | --- | --- |
| Clientes / mascotas / citas / pendientes | Todo | Todo | Crear y editar (sin eliminar) |
| Registrar ventas | Sí | Sí | Sí |
| Administrar catálogo de servicios/productos | Sí | No | No |
| Consultar inventario | Sí | Sí | Sí |
| Registrar productos y ajustar existencias | Sí | No | No |
| Historial clínico | Todo | Todo | Solo lectura |
| Usuarios | Sí | No | No |
| Configuración tributaria | Sí | No | No |

## Facturación

El módulo permite administrar conceptos de servicio/producto, registrar ventas con
cantidades, descuentos e IGV, asociarlas a clientes y consultar/imprimir su detalle.
La tasa de IGV se elige al agregar cada concepto a la venta y queda guardada en su
detalle; no se configura en el catálogo. Valida la afectación y tasa aplicables con tu
asesor tributario antes de usar los importes como referencia contable.
En la venta puedes escanear el código del catálogo con un lector USB/Bluetooth en modo
teclado y sufijo Enter: cada lectura agrega una unidad y las lecturas repetidas aumentan
la cantidad. El lector identifica el concepto; el precio y el stock se toman del catálogo.

**En esta versión, cada registro es interno y no tiene validez tributaria.** No se
genera una serie/correlativo fiscal, XML tributario, PDF tributario, constancia ni
respuesta SUNAT. La página permite imprimir/guardar en PDF desde el navegador; el
descargable directo es HTML. No se debe presentar como comprobante electrónico.
Las ventas se guardan en SQLite y el detalle conserva el nombre, documento e importes
que tenía el cliente al momento del registro. Las migraciones se aplican al iniciar
la aplicación, sin un comando manual; respalda `data/` antes de actualizar.

### Inventario

El administrador puede registrar productos con valor unitario y stock inicial, y ajustar
existencias con ingresos o salidas que requieren un motivo. Los movimientos quedan
auditados. Cada venta de productos descuenta el stock de forma transaccional; si no hay
existencias suficientes, se rechaza toda la venta. Los servicios no afectan inventario.
El catálogo incluye código único, descripción, tipo (bien o servicio), unidad de medida
y valor unitario. Hay unidades comunes para veterinaria y se puede escribir una propia.
Las cantidades admiten hasta tres decimales.

### Búsqueda DNI/RUC

No se incluye un proveedor de consulta ni se asume que el DNI tenga una API pública y
gratuita. La consulta queda desactivada si no configuras una fuente autorizada en el
servidor. Copia `.env.example` a `.env.local` y define `CUSTOMER_LOOKUP_URL`; el endpoint
HTTPS debe aceptar `documentType` y `documentNumber` como parámetros y responder JSON
con `tipo_documento`, `numero_documento`, `nombre` y opcionalmente `direccion`,
`nombres`, `apellido_paterno`, `apellido_materno`, `nombre_comercial`,
`estado_contribuyente`, `condicion_domicilio`, `departamento`, `provincia` y `distrito`.
Si la fuente necesita autenticación Bearer, configura `CUSTOMER_LOOKUP_API_KEY`; la clave
permanece en el servidor. Los campos consultados se guardan en la ficha del cliente y
como snapshot de la venta. Si la fuente falla o no está configurada, se permite completar
los datos manualmente. Verifica con el proveedor sus condiciones, precio, límites y
autorización antes de usarlo. La consulta no equivale a emitir un comprobante electrónico.
SUNAT también ofrece una [pantalla interactiva de Consulta RUC](https://e-consultaruc.sunat.gob.pe/cl-ti-itmrconsruc/jcrS00Alias)
con búsqueda por RUC, documento o razón social; no se encontró allí un contrato público
de API para automatizar esas consultas. El sistema no usa scraping de esa pantalla.

### Emisión electrónica SUNAT

La integración directa tiene una primera implementación técnica, pero permanece
desactivada hasta recibir configuración real y aprobar homologación. Ya incluye:
reservar series y correlativos, generar XML UBL 2.1 de facturas y boletos, firmar con
XMLDSig, crear ZIP, usar los SOAP oficiales `sendBill`, `sendSummary`, `getStatus` y
`getStatusCdr`, interpretar CDR, guardar XML/CDR/PDF y ejecutar una cola persistente
con reintentos y auditoría. No se debe habilitar con datos de demostración ni se marca
ningún documento como aceptado sin recibir y validar un CDR real.

Saber que el contribuyente está en RMT no basta para concluir su obligación,
habilitación o modalidad de emisión. Deben confirmarse el estado del RUC/emisor,
tipos de operación, Clave SOL secundaria con perfil de grandes emisores, certificado
comunicado a SUNAT y el caso de homologación aplicable. No hay scraping ni proveedores
intermediarios.

Antes de habilitar la emisión real, confirma la modalidad y sus requisitos vigentes
directamente con SUNAT para el RMT y el contribuyente. Fuentes oficiales de referencia:

- [Portal de comprobantes de pago electrónicos SUNAT](https://cpe.sunat.gob.pe/)
- [Guías, manuales, archivos XSD/XSL y servicios web](https://cpe.sunat.gob.pe/guias-y-manuales)
- [Cambios anunciados para 2027](https://cpe.sunat.gob.pe/cambios-para-2027)

La página oficial de guías, revisada el 15/12/2026, lista guías UBL 2.1 para facturas,
boletas y notas, una guía de resumen diario 2.0, el Manual del Programador y un catálogo
de servicios web publicado en mayo de 2026. La misma página identifica los XSL UBL 2.1
como actualizados al 17/11/2026 y los XSD UBL 2.1 al 28/02/2022. El contenido de esos
manuales y contratos no se ha podido validar de forma fiable desde este entorno; no se
han codificado métodos, endpoints ni payloads por inferencia.

La página oficial de cambios para 2027, modificada el 14/12/2026, anuncia nuevas
validaciones/campos y la reducción de siete a tres días calendario para el envío de
determinados comprobantes, contados desde el día siguiente de emisión. Falta confirmar
su alcance y vigencia aplicable contra las resoluciones publicadas en esa página antes
de incorporarlo. La R.S. N.° 117-2017/SUNAT corresponde al ámbito de los OSE y no basta
como especificación de una conexión directa del contribuyente.

Los requisitos técnicos, credenciales, firma, servicios de envío, resúmenes de boletas
y evidencias de aceptación no están configurados ni validados en producción. No emitas
documentos reales desde este módulo.

Se agregó almacenamiento local privado para conservar archivos originales, XML firmados,
CDR y PDF por comprobante, con permisos restrictivos y verificación SHA-256 al leerlos.
Esto prepara la persistencia, pero no genera, firma ni envía documentos; tampoco cambia
el estado SUNAT de los registros internos.

La sección **Configuración tributaria** permite registrar emisores separados y sus
series para conservar la configuración al pasar de un RUC a otro. Los correlativos se
reservan de forma transaccional al generar el comprobante. La configuración SUNAT real
usa variables de entorno protegidas; certificados y credenciales no se guardan en SQLite
ni se solicitan desde la interfaz.

## Datos

La base SQLite se guarda en:

```text
data/veterinaria.db
```

Los artefactos tributarios preparados para la integración se guardan bajo
`data/sunat-artifacts/` y no se sirven como archivos públicos de Next.js. El comando
`npm run db:backup` copia también estos archivos a una carpeta de respaldo separada.
Restringe el acceso a los respaldos y guárdalos fuera del equipo servidor.

Para crear una copia consistente aun con SQLite en modo WAL, ejecuta:

```bash
npm run db:backup
```

El archivo se guarda con fecha en `backups/` (carpeta ignorada por Git). Copia esos
archivos fuera del equipo servidor y comprueba su restauración periódicamente. Los
registros y el detalle interno de ventas están incluidos en la base. La impresión a
PDF se realiza desde el navegador y no se conserva automáticamente en el servidor.

## Variables de entorno

Las únicas variables nuevas usadas por el módulo son opcionales:

- `CUSTOMER_LOOKUP_URL`: endpoint HTTPS del proveedor/proxy de consulta de documentos.
- `CUSTOMER_LOOKUP_API_KEY`: token Bearer opcional para esa fuente.
- `SESSION_SECRET`: secreto de sesión ya existente; en producción define uno aleatorio.
- `SUNAT_ENABLED`: debe ser `1` solo después de homologación aprobada.
- `SUNAT_ENVIRONMENT`: `pruebas` o `produccion`.
- `SUNAT_SOL_RUC`, `SUNAT_SOL_USER`, `SUNAT_SOL_PASSWORD`: credenciales SOL secundarias.
- `SUNAT_CERT_PEM_PATH`, `SUNAT_KEY_PEM_PATH`: certificado y clave privada en PEM.
- `SUNAT_P12_PATH`, `SUNAT_P12_PASSWORD`: alternativa P12 protegida.

No se utilizan todavía variables de SUNAT porque la emisión automática sigue desactivada.
No pongas secretos en archivos versionados. `.env.example` documenta el contrato de
consulta; los archivos `.env` quedan ignorados por Git.

## Pruebas

```bash
npm test
```

Estas pruebas cubren cálculos monetarios, validación de documento, persistencia SQLite,
reintentos idempotentes, migración desde clientes con DNI y respaldo WAL. No simulan
la aceptación de SUNAT.

## Notas para el hardware

- No necesita MySQL/PostgreSQL ni Docker
- Un solo proceso Node + archivo SQLite
- Ideal para uso interno de clínica (no expuesto a Internet)
