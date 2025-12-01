/**
 * AI Analysis Service
 * Uses GPT-4 to analyze transcriptions and generate viral scripts
 */

const OpenAI = require('openai');
const { retryWithBackoff } = require('../utils/helpers');

// Initialize OpenAI client
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

/**
 * Analyze transcriptions to identify viral patterns
 * @param {Array<Object>} transcriptions - Array of transcription objects with metadata
 * @param {Object} profileInfo - Profile information (username, platform, etc.)
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Object>} Analysis results
 */
async function analyzeTranscriptions(transcriptions, profileInfo, onProgress = () => {}) {
  console.log(`[Analysis] Starting analysis of ${transcriptions.length} transcriptions`);
  onProgress('Analyzing content patterns...');

  // Prepare transcription data for analysis
  const transcriptionData = transcriptions
    .filter(t => t.success && t.transcription?.text)
    .map((t, index) => ({
      videoNumber: index + 1,
      text: t.transcription.text,
      duration: t.transcription.duration,
      views: t.metadata?.views || 0,
      likes: t.metadata?.likes || 0,
      comments: t.metadata?.comments || 0,
      caption: t.metadata?.caption || ''
    }));

  if (transcriptionData.length === 0) {
    throw new Error('No valid transcriptions to analyze');
  }

  const systemPrompt = `Eres un experto analista de contenido viral en redes sociales con años de experiencia analizando videos de alto rendimiento en Instagram y TikTok. Tu especialidad es identificar patrones que hacen que el contenido se vuelva viral y generar insights accionables.

Tu análisis debe ser profundo, específico y basado en datos. No des respuestas genéricas - cada insight debe estar respaldado por ejemplos concretos de las transcripciones proporcionadas.`;

  const userPrompt = `Analiza las siguientes ${transcriptionData.length} transcripciones de videos virales del perfil @${profileInfo.username} en ${profileInfo.platform}.

DATOS DE LOS VIDEOS:
${JSON.stringify(transcriptionData, null, 2)}

REALIZA UN ANÁLISIS COMPLETO QUE INCLUYA:

1. **PATRONES DE HOOKS (Primeros 3-5 segundos)**
   - Identifica las frases exactas usadas para captar atención
   - Clasifica los tipos de hooks (pregunta, afirmación impactante, promesa, controversia, etc.)
   - Porcentaje de efectividad de cada tipo basado en engagement

2. **ESTRUCTURA NARRATIVA**
   - Patrón común de estructura (introducción → desarrollo → conclusión)
   - Duración óptima de cada sección
   - Técnicas de transición utilizadas
   - Momentos de clímax o puntos de inflexión

3. **TONO Y ESTILO DE COMUNICACIÓN**
   - Nivel de formalidad (1-10)
   - Energía y ritmo del habla
   - Uso de humor o emociones
   - Lenguaje inclusivo o directo
   - Muletillas o frases recurrentes

4. **TEMAS Y PALABRAS CLAVE**
   - Temas principales abordados
   - Palabras y frases que se repiten
   - Nichos o subnichos identificados
   - Puntos de dolor que aborda

5. **CALL-TO-ACTIONS (CTAs)**
   - Tipos de CTAs utilizados
   - Posición del CTA en el video
   - Frases exactas de CTA más efectivas
   - CTAs implícitos vs explícitos

6. **TÉCNICAS DE RETENCIÓN**
   - Loops abiertos detectados
   - Promesas de valor
   - Elementos de curiosidad
   - Pattern interrupts

7. **DURACIÓN ÓPTIMA**
   - Duración promedio de videos exitosos
   - Correlación entre duración y engagement
   - Duración recomendada por tipo de contenido

8. **MÉTRICAS DE ENGAGEMENT**
   - Factores que correlacionan con mayor engagement
   - Patrones en videos con más comentarios vs más likes
   - Elementos que generan compartidos

Responde ÚNICAMENTE con un objeto JSON válido con la siguiente estructura:
{
  "hooks": {
    "patterns": [{"type": "string", "example": "string", "effectiveness": number}],
    "bestPerforming": "string",
    "commonElements": ["string"]
  },
  "narrativeStructure": {
    "pattern": "string",
    "sections": [{"name": "string", "durationSeconds": number, "purpose": "string"}],
    "transitions": ["string"]
  },
  "toneAndStyle": {
    "formalityLevel": number,
    "energyLevel": number,
    "characteristics": ["string"],
    "recurringPhrases": ["string"],
    "emotionalTone": "string"
  },
  "themesAndKeywords": {
    "mainTopics": ["string"],
    "keywords": ["string"],
    "painPoints": ["string"],
    "niche": "string"
  },
  "callToActions": {
    "types": ["string"],
    "bestExamples": ["string"],
    "optimalPosition": "string",
    "effectiveness": "string"
  },
  "retentionTechniques": {
    "openLoops": ["string"],
    "valuePromises": ["string"],
    "curiosityElements": ["string"],
    "patternInterrupts": ["string"]
  },
  "optimalDuration": {
    "averageSeconds": number,
    "recommendedRange": {"min": number, "max": number},
    "correlation": "string"
  },
  "engagementInsights": {
    "highEngagementFactors": ["string"],
    "commentDrivers": ["string"],
    "shareDrivers": ["string"]
  },
  "overallStrategy": "string",
  "uniqueSellingPoints": ["string"],
  "improvementAreas": ["string"]
}`;

  try {
    const response = await retryWithBackoff(
      () => openai.chat.completions.create({
        model: 'gpt-4-turbo-preview',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.7,
        max_tokens: 4000,
        response_format: { type: 'json_object' }
      }),
      3,
      2000
    );

    const analysisText = response.choices[0].message.content;
    const analysis = JSON.parse(analysisText);

    console.log('[Analysis] Pattern analysis complete');
    onProgress('Analysis complete');

    return {
      success: true,
      analysis,
      metadata: {
        videosAnalyzed: transcriptionData.length,
        totalDuration: transcriptionData.reduce((sum, t) => sum + (t.duration || 0), 0),
        averageEngagement: transcriptionData.reduce((sum, t) => sum + t.views + t.likes, 0) / transcriptionData.length,
        analyzedAt: new Date().toISOString()
      }
    };

  } catch (error) {
    console.error('[Analysis] Error:', error.message);
    throw new Error(`Analysis failed: ${error.message}`);
  }
}

/**
 * Generate viral scripts based on analysis
 * @param {Object} analysis - Analysis results from analyzeTranscriptions
 * @param {Object} profileInfo - Profile information
 * @param {number} count - Number of scripts to generate (default: 5)
 * @param {Function} onProgress - Progress callback
 * @returns {Promise<Array>} Array of generated scripts
 */
async function generateScripts(analysis, profileInfo, count = 5, onProgress = () => {}) {
  console.log(`[Scripts] Generating ${count} viral scripts`);
  onProgress('Generating viral scripts...');

  const systemPrompt = `Eres un guionista experto en contenido viral para ${profileInfo.platform}. Creas guiones que capturan la atención en los primeros 3 segundos, mantienen al espectador enganchado y generan acción.

Tu escritura es natural, conversacional y optimizada para el formato de video corto. Cada palabra cuenta y cada segundo está diseñado para maximizar retención y engagement.`;

  const userPrompt = `Basándote en el siguiente análisis del perfil @${profileInfo.username}, genera ${count} guiones virales ÚNICOS que sigan los patrones detectados pero con contenido original.

ANÁLISIS DEL PERFIL:
${JSON.stringify(analysis.analysis, null, 2)}

GENERA ${count} GUIONES con esta estructura EXACTA para cada uno:

1. **Título sugerido**: Un título atractivo y clickeable
2. **Hook (3-5 segundos)**: Las palabras EXACTAS para los primeros segundos - debe captar atención inmediata
3. **Desarrollo**: El cuerpo del contenido en bullet points claros
4. **Cierre + CTA**: Cómo terminar el video y qué acción pedir
5. **Duración estimada**: En segundos
6. **Notas de producción**:
   - Ángulos de cámara sugeridos
   - Momentos para cortes/transiciones
   - Música o sonido sugerido
   - Expresiones faciales/lenguaje corporal
7. **Score de viralidad**: Del 1-10 con justificación breve

IMPORTANTE:
- Los hooks deben ser diferentes entre sí (variedad de técnicas)
- El contenido debe ser aplicable a diferentes subtemas del nicho
- Incluye elementos específicos del estilo detectado
- Los guiones deben poder grabarse fácilmente

Responde ÚNICAMENTE con un array JSON válido:
[
  {
    "id": 1,
    "title": "string",
    "hook": {
      "text": "string (las palabras exactas)",
      "technique": "string (tipo de hook usado)",
      "durationSeconds": number
    },
    "development": {
      "points": ["string"],
      "keyMessages": ["string"],
      "transitionCues": ["string"]
    },
    "closing": {
      "text": "string",
      "cta": "string",
      "ctaType": "string"
    },
    "estimatedDurationSeconds": number,
    "productionNotes": {
      "cameraAngles": ["string"],
      "cutMoments": ["string"],
      "suggestedMusic": "string",
      "bodyLanguage": ["string"],
      "visualElements": ["string"]
    },
    "viralityScore": {
      "score": number,
      "justification": "string"
    },
    "targetEmotion": "string",
    "hashtags": ["string"]
  }
]`;

  try {
    const response = await retryWithBackoff(
      () => openai.chat.completions.create({
        model: 'gpt-4-turbo-preview',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        temperature: 0.9, // Higher creativity for scripts
        max_tokens: 4000,
        response_format: { type: 'json_object' }
      }),
      3,
      2000
    );

    const scriptsText = response.choices[0].message.content;
    let scripts;

    try {
      const parsed = JSON.parse(scriptsText);
      // Handle both array and object with scripts property
      scripts = Array.isArray(parsed) ? parsed : parsed.scripts || [parsed];
    } catch (parseError) {
      console.error('[Scripts] JSON parse error, attempting recovery');
      // Try to extract array from response
      const arrayMatch = scriptsText.match(/\[[\s\S]*\]/);
      if (arrayMatch) {
        scripts = JSON.parse(arrayMatch[0]);
      } else {
        throw new Error('Failed to parse scripts response');
      }
    }

    console.log(`[Scripts] Generated ${scripts.length} scripts`);
    onProgress('Scripts generated successfully');

    return {
      success: true,
      scripts,
      metadata: {
        count: scripts.length,
        basedOnVideos: analysis.metadata?.videosAnalyzed || 0,
        generatedAt: new Date().toISOString()
      }
    };

  } catch (error) {
    console.error('[Scripts] Error:', error.message);
    throw new Error(`Script generation failed: ${error.message}`);
  }
}

/**
 * Generate a single custom script with specific parameters
 * @param {Object} analysis - Analysis results
 * @param {Object} options - Custom options (topic, emotion, duration, etc.)
 * @returns {Promise<Object>} Generated script
 */
async function generateCustomScript(analysis, options = {}) {
  const {
    topic = 'general',
    targetEmotion = 'curiosity',
    duration = 60,
    hookType = 'question',
    includeHumor = false
  } = options;

  const systemPrompt = `Eres un guionista experto en contenido viral. Genera un guion específico según los parámetros dados.`;

  const userPrompt = `Genera UN guion viral con estos parámetros:
- Tema: ${topic}
- Emoción objetivo: ${targetEmotion}
- Duración: ${duration} segundos
- Tipo de hook: ${hookType}
- Incluir humor: ${includeHumor ? 'Sí' : 'No'}

Análisis de referencia:
${JSON.stringify(analysis.analysis?.toneAndStyle || {}, null, 2)}

Responde con un objeto JSON con la estructura de guion completa.`;

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4-turbo-preview',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 0.9,
      max_tokens: 2000,
      response_format: { type: 'json_object' }
    });

    return JSON.parse(response.choices[0].message.content);
  } catch (error) {
    throw new Error(`Custom script generation failed: ${error.message}`);
  }
}

/**
 * Summarize transcription content
 * @param {string} text - Transcription text
 * @returns {Promise<string>} Summary
 */
async function summarizeTranscription(text) {
  if (!text || text.length < 100) {
    return text;
  }

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-3.5-turbo',
      messages: [
        {
          role: 'system',
          content: 'Resume el siguiente texto de video en 2-3 oraciones concisas, capturando los puntos principales.'
        },
        { role: 'user', content: text }
      ],
      temperature: 0.5,
      max_tokens: 200
    });

    return response.choices[0].message.content;
  } catch (error) {
    console.error('[Summary] Error:', error.message);
    return text.substring(0, 200) + '...';
  }
}

/**
 * Analyze a single video's potential
 * @param {Object} videoData - Video data with transcription
 * @returns {Promise<Object>} Viral potential analysis
 */
async function analyzeViralPotential(videoData) {
  const { transcription, views, likes, comments } = videoData;

  if (!transcription?.text) {
    return { score: 0, factors: [] };
  }

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-3.5-turbo',
      messages: [
        {
          role: 'system',
          content: 'Analiza el potencial viral de este contenido de video y da un score del 1-10 con factores específicos.'
        },
        {
          role: 'user',
          content: `Transcripción: ${transcription.text}\nVistas: ${views}\nLikes: ${likes}\nComentarios: ${comments}`
        }
      ],
      temperature: 0.7,
      max_tokens: 500,
      response_format: { type: 'json_object' }
    });

    return JSON.parse(response.choices[0].message.content);
  } catch (error) {
    return { score: 5, factors: ['Unable to analyze'], error: error.message };
  }
}

module.exports = {
  analyzeTranscriptions,
  generateScripts,
  generateCustomScript,
  summarizeTranscription,
  analyzeViralPotential
};
