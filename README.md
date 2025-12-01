# Viral Content Analyzer

Una aplicacion web completa para analizar perfiles de Instagram y TikTok, extraer sus videos mas populares, transcribirlos y generar guiones virales basados en patrones detectados.

## Caracteristicas

- **Scraping de perfiles publicos** de Instagram y TikTok usando Puppeteer
- **Descarga automatica** de los top 10 videos mas populares
- **Transcripcion con IA** usando OpenAI Whisper
- **Analisis de patrones virales** con GPT-4:
  - Hooks (primeros 3-5 segundos)
  - Estructura narrativa
  - Tono y estilo de comunicacion
  - Temas y palabras clave
  - CTAs utilizados
  - Tecnicas de retencion
- **Generacion de guiones** personalizados basados en los patrones detectados
- **Interfaz moderna** con modo oscuro/claro
- **Sistema de jobs asincrono** con polling de progreso

## Stack Tecnologico

- **Backend:** Node.js + Express
- **Frontend:** HTML/CSS/JavaScript vanilla
- **APIs:** OpenAI (Whisper + GPT-4)
- **Scraping:** Puppeteer
- **Procesamiento:** FFmpeg
- **Base de datos:** JSON files (en memoria)

## Requisitos Previos

### 1. Node.js
Asegurate de tener Node.js version 18 o superior instalado:

```bash
node --version  # Debe ser >= 18.0.0
```

### 2. FFmpeg
FFmpeg es necesario para extraer audio de los videos.

**Ubuntu/Debian:**
```bash
sudo apt update
sudo apt install ffmpeg
```

**macOS (con Homebrew):**
```bash
brew install ffmpeg
```

**Windows:**
1. Descarga FFmpeg desde https://ffmpeg.org/download.html
2. Extrae los archivos
3. Agrega la carpeta `bin` al PATH del sistema

Verifica la instalacion:
```bash
ffmpeg -version
```

### 3. OpenAI API Key
Necesitas una API key de OpenAI con acceso a:
- Whisper API (para transcripcion)
- GPT-4 Turbo (para analisis y generacion de scripts)

Obtener API key: https://platform.openai.com/api-keys

## Instalacion

1. **Clona o descarga el proyecto:**
```bash
cd viral-content-analyzer
```

2. **Instala las dependencias:**
```bash
npm install
```

3. **Configura las variables de entorno:**
```bash
cp .env.example .env
```

4. **Edita el archivo `.env` y agrega tu API key de OpenAI:**
```env
OPENAI_API_KEY=sk-tu-api-key-aqui
PORT=3000
NODE_ENV=development
MAX_VIDEOS=10
```

## Uso

### Iniciar el servidor

**Modo desarrollo (con hot reload):**
```bash
npm run dev
```

**Modo produccion:**
```bash
npm start
```

El servidor estara disponible en `http://localhost:3000`

### Usar la aplicacion

1. Abre `http://localhost:3000` en tu navegador
2. Selecciona la plataforma (Instagram o TikTok)
3. Ingresa el nombre de usuario (sin @)
4. Haz clic en "Analizar y Generar Guiones"
5. Espera mientras el sistema:
   - Scrapea el perfil
   - Descarga los videos
   - Extrae el audio
   - Transcribe el contenido
   - Analiza patrones
   - Genera guiones virales
6. Explora los resultados en las tres pestanas:
   - Videos Analizados
   - Analisis Completo
   - Guiones Generados
7. Descarga los resultados en JSON o Markdown

## API Endpoints

| Metodo | Endpoint | Descripcion |
|--------|----------|-------------|
| POST | `/api/analyze` | Inicia un nuevo analisis |
| GET | `/api/status/:jobId` | Obtiene el estado de un job |
| GET | `/api/results/:jobId` | Obtiene los resultados de un job |
| GET | `/api/jobs` | Lista todos los jobs activos |
| DELETE | `/api/jobs/:jobId` | Cancela un job en progreso |
| GET | `/api/health` | Health check |

### Ejemplo de uso con cURL

```bash
# Iniciar analisis
curl -X POST http://localhost:3000/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"username": "garyvee", "platform": "instagram"}'

# Respuesta:
# {"success":true,"jobId":"job_1234567890_abc123","message":"Analysis started..."}

# Verificar estado
curl http://localhost:3000/api/status/job_1234567890_abc123

# Obtener resultados
curl http://localhost:3000/api/results/job_1234567890_abc123
```

## Estructura del Proyecto

```
viral-content-analyzer/
├── backend/
│   ├── server.js              # Servidor Express principal
│   ├── controllers/
│   │   ├── scraperController.js   # Logica principal del flujo
│   │   └── analysisController.js  # Endpoints adicionales
│   ├── services/
│   │   ├── instagramScraper.js    # Scraper de Instagram
│   │   ├── tiktokScraper.js       # Scraper de TikTok
│   │   ├── videoDownloader.js     # Descarga de videos
│   │   ├── transcriptionService.js # Transcripcion con Whisper
│   │   └── aiAnalysisService.js   # Analisis con GPT-4
│   ├── utils/
│   │   ├── videoProcessor.js      # Procesamiento con FFmpeg
│   │   └── helpers.js             # Utilidades generales
│   ├── temp/                      # Archivos temporales
│   └── data/                      # Datos persistentes
├── frontend/
│   ├── index.html                 # Pagina principal
│   ├── styles.css                 # Estilos CSS
│   └── app.js                     # Logica del frontend
├── .env.example                   # Plantilla de variables de entorno
├── .env                           # Variables de entorno (no en git)
├── .gitignore                     # Archivos ignorados por git
├── package.json                   # Dependencias del proyecto
└── README.md                      # Este archivo
```

## Ejemplos de Uso

### Ejemplo 1: Analizar @garyvee en Instagram

**Input:**
- Plataforma: Instagram
- Usuario: garyvee

**Output esperado:**
- Analisis de sus 10 reels mas populares
- Patrones detectados: hooks directos, frases cortas, camara de frente, energia alta
- 5 guiones siguiendo su estilo con hooks energeticos y CTAs directos

### Ejemplo 2: Analizar @charlidamelio en TikTok

**Input:**
- Plataforma: TikTok
- Usuario: charlidamelio

**Output esperado:**
- Analisis de videos de baile/trends
- Estructura de sus videos mas virales
- 5 guiones de videos con hooks visuales y transiciones rapidas

## Limitaciones y Consideraciones

### Perfiles Privados
El sistema solo funciona con **perfiles publicos**. Los perfiles privados mostraran un error.

### Rate Limiting
- **API:** Maximo 5 requests por IP cada 10 minutos
- **Scraping:** Se incluyen delays aleatorios para evitar bloqueos

### Costos de API
El uso de OpenAI tiene costos asociados:
- **Whisper:** ~$0.006 por minuto de audio
- **GPT-4 Turbo:** ~$0.01-0.03 por 1K tokens

Una sesion tipica (10 videos) puede costar entre $0.50 y $2.00 USD.

### Descarga de Videos
La descarga de videos depende de la estructura actual de Instagram/TikTok. Si las plataformas cambian sus estructuras, puede ser necesario actualizar los scrapers.

## Solucion de Problemas

### "FFmpeg not found"
Asegurate de que FFmpeg esta instalado y en el PATH:
```bash
ffmpeg -version
```

### "Profile not found"
- Verifica que el nombre de usuario sea correcto
- Asegurate de que el perfil sea publico
- No incluyas el @ en el nombre de usuario

### "OpenAI API error"
- Verifica que tu API key sea valida
- Asegurate de tener credito suficiente
- Verifica que tengas acceso a GPT-4

### Timeout durante scraping
Instagram y TikTok pueden bloquear temporalmente si se hacen muchas solicitudes. Espera unos minutos e intenta de nuevo.

## Desarrollo

### Agregar nuevas plataformas
1. Crea un nuevo archivo en `backend/services/` (ej: `youtubeScraper.js`)
2. Implementa las funciones `scrapeProfile` y `getVideoDetails`
3. Agrega la opcion en el frontend y en el controlador

### Personalizar prompts de GPT
Los prompts estan en `backend/services/aiAnalysisService.js`. Puedes modificarlos para:
- Cambiar el idioma de respuesta
- Ajustar el nivel de detalle
- Agregar nuevos tipos de analisis

## Seguridad

- Las API keys nunca se exponen al frontend
- Inputs validados y sanitizados
- Rate limiting implementado
- No se almacenan datos sensibles

## Licencia

MIT License - Libre para uso personal y comercial.

## Disclaimer

Este proyecto es solo para fines educativos y de investigacion. El scraping de contenido debe realizarse respetando los terminos de servicio de cada plataforma. No nos hacemos responsables del mal uso de esta herramienta.
