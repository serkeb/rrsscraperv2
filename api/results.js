// Vercel Serverless Function - Get Results
// Genera resultados de demo con GPT-4 si hay API key disponible

const OpenAI = require('openai');

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');

  const { jobId, username = 'demo_user', platform = 'instagram' } = req.query;

  if (!jobId) {
    return res.status(400).json({ success: false, error: 'Job ID required' });
  }

  try {
    let analysis = getDemoAnalysis();
    let scripts = getDemoScripts();

    // Si hay API key, generar contenido real con GPT-4
    if (process.env.OPENAI_API_KEY) {
      try {
        const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

        const response = await openai.chat.completions.create({
          model: 'gpt-4-turbo-preview',
          messages: [
            {
              role: 'system',
              content: 'Eres un experto en contenido viral para redes sociales. Genera analisis y guiones en español.'
            },
            {
              role: 'user',
              content: `Genera un analisis de patrones virales y 3 guiones para un creador de contenido en ${platform} con username @${username}. Responde en JSON con esta estructura:
{
  "analysis": {
    "hooks": { "patterns": [{"type": "string", "example": "string", "effectiveness": 85}], "bestPerforming": "string" },
    "toneAndStyle": { "formalityLevel": 5, "energyLevel": 8, "emotionalTone": "string", "recurringPhrases": ["string"] },
    "themesAndKeywords": { "mainTopics": ["string"], "keywords": ["string"], "niche": "string" },
    "callToActions": { "bestExamples": ["string"], "optimalPosition": "string" },
    "optimalDuration": { "averageSeconds": 45, "recommendedRange": { "min": 30, "max": 60 } },
    "overallStrategy": "string"
  },
  "scripts": [
    {
      "id": 1,
      "title": "string",
      "hook": { "text": "string", "technique": "string", "durationSeconds": 3 },
      "development": { "points": ["string"] },
      "closing": { "text": "string", "cta": "string" },
      "estimatedDurationSeconds": 45,
      "viralityScore": { "score": 8, "justification": "string" },
      "hashtags": ["string"]
    }
  ]
}`
            }
          ],
          temperature: 0.8,
          max_tokens: 3000,
          response_format: { type: 'json_object' }
        });

        const generated = JSON.parse(response.choices[0].message.content);
        analysis = generated.analysis || analysis;
        scripts = generated.scripts || scripts;
      } catch (aiError) {
        console.error('GPT-4 error, using demo data:', aiError.message);
      }
    }

    res.json({
      success: true,
      results: {
        profile: {
          username: username,
          platform: platform,
          profileUrl: `https://${platform === 'tiktok' ? 'tiktok.com/@' : 'instagram.com/'}${username}`,
          followers: Math.floor(Math.random() * 1000000) + 10000,
          note: 'Demo data - Deploy to Railway/Render for real scraping'
        },
        videos: getDemoVideos(platform),
        analysis,
        scripts,
        metadata: {
          videosAnalyzed: 10,
          analysisDate: new Date().toISOString(),
          isDemo: true
        }
      }
    });

  } catch (error) {
    console.error('Results error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
};

function getDemoVideos(platform) {
  return Array.from({ length: 10 }, (_, i) => ({
    id: `video_${i + 1}`,
    url: `https://${platform}.com/video/${i + 1}`,
    thumbnail: null,
    views: Math.floor(Math.random() * 500000) + 10000,
    likes: Math.floor(Math.random() * 50000) + 1000,
    comments: Math.floor(Math.random() * 5000) + 100,
    caption: `Video de ejemplo #${i + 1} - Contenido viral`,
    transcription: 'Transcripcion de ejemplo para demostrar la funcionalidad.'
  }));
}

function getDemoAnalysis() {
  return {
    hooks: {
      patterns: [
        { type: 'Pregunta directa', example: '¿Sabias que...?', effectiveness: 85 },
        { type: 'Afirmacion impactante', example: 'Esto cambio mi vida', effectiveness: 78 },
        { type: 'Controversia suave', example: 'Nadie te dice esto pero...', effectiveness: 82 }
      ],
      bestPerforming: '¿Quieres saber el secreto que nadie te cuenta?',
      commonElements: ['Curiosidad', 'Urgencia', 'Valor inmediato']
    },
    toneAndStyle: {
      formalityLevel: 4,
      energyLevel: 8,
      emotionalTone: 'Energetico y motivacional',
      recurringPhrases: ['Escucha esto', 'Te voy a contar', 'Esto es importante'],
      characteristics: ['Directo', 'Conversacional', 'Entusiasta']
    },
    themesAndKeywords: {
      mainTopics: ['Productividad', 'Crecimiento personal', 'Consejos practicos'],
      keywords: ['exito', 'secreto', 'cambio', 'resultado', 'facil'],
      painPoints: ['Falta de tiempo', 'No saber por donde empezar'],
      niche: 'Desarrollo personal y productividad'
    },
    callToActions: {
      types: ['Seguir', 'Guardar', 'Compartir', 'Comentar'],
      bestExamples: ['Guarda esto para despues', 'Comenta si te identificas', 'Sigueme para mas'],
      optimalPosition: 'Ultimos 3-5 segundos',
      effectiveness: 'Alto cuando es especifico'
    },
    retentionTechniques: {
      openLoops: ['Espera al final...', 'Pero hay algo mas...'],
      valuePromises: ['Te voy a dar 3 tips'],
      curiosityElements: ['Pattern interrupt', 'Revelacion gradual']
    },
    optimalDuration: {
      averageSeconds: 42,
      recommendedRange: { min: 30, max: 60 },
      correlation: 'Videos de 30-45s tienen mejor retencion'
    },
    overallStrategy: 'Contenido educativo con energia alta, hooks basados en curiosidad, y CTAs que invitan a la interaccion.'
  };
}

function getDemoScripts() {
  return [
    {
      id: 1,
      title: 'El Secreto de la Productividad Matutina',
      hook: {
        text: 'Si haces esto cada manana, tu productividad se va a triplicar. Mira...',
        technique: 'Promesa de valor + curiosidad',
        durationSeconds: 4
      },
      development: {
        points: [
          'Despierta 30 minutos antes de lo normal',
          'Los primeros 10 minutos: nada de telefono',
          'Escribe las 3 tareas mas importantes del dia',
          'Empieza por la mas dificil'
        ],
        keyMessages: ['Disciplina matutina', 'Enfoque', 'Resultados']
      },
      closing: {
        text: 'Prueba esto por una semana y me cuentas en los comentarios.',
        cta: 'Guarda este video para empezar manana',
        ctaType: 'Save + engagement'
      },
      estimatedDurationSeconds: 45,
      productionNotes: {
        cameraAngles: ['Close-up frontal', 'Cambio a plano medio'],
        suggestedMusic: 'Lo-fi beats energeticos',
        bodyLanguage: ['Contacto visual directo', 'Gestos con las manos']
      },
      viralityScore: {
        score: 8,
        justification: 'Hook fuerte, contenido practico, CTA claro'
      },
      targetEmotion: 'Motivacion',
      hashtags: ['productividad', 'rutina', 'exito', 'tips']
    },
    {
      id: 2,
      title: 'Error que Todos Cometen en Redes',
      hook: {
        text: 'El 90% de la gente comete este error y por eso no crece en redes...',
        technique: 'Estadistica + pain point',
        durationSeconds: 4
      },
      development: {
        points: [
          'Publican sin estrategia',
          'No conocen a su audiencia',
          'Copian en vez de adaptar',
          'La solucion: analiza que funciona y hazlo tuyo'
        ]
      },
      closing: {
        text: 'Deja de cometer este error desde hoy.',
        cta: 'Sigueme para mas tips de crecimiento',
        ctaType: 'Follow'
      },
      estimatedDurationSeconds: 40,
      productionNotes: {
        cameraAngles: ['POV hablando a camara'],
        suggestedMusic: 'Trending sound dramatico',
        bodyLanguage: ['Expresion seria al inicio', 'Sonrisa al final']
      },
      viralityScore: {
        score: 7,
        justification: 'Tema relevante, hook con dato, buen CTA'
      },
      targetEmotion: 'Curiosidad',
      hashtags: ['redessociales', 'crecimiento', 'errores', 'tips']
    },
    {
      id: 3,
      title: '3 Habitos que Cambiaron Mi Vida',
      hook: {
        text: 'Estos 3 habitos me tomaron de cero a donde estoy hoy. El tercero es el mas importante...',
        technique: 'Lista + open loop',
        durationSeconds: 5
      },
      development: {
        points: [
          'Habito 1: Leer 20 minutos al dia',
          'Habito 2: Hacer ejercicio aunque sea 15 minutos',
          'Habito 3: Revisar mis metas cada noche antes de dormir'
        ]
      },
      closing: {
        text: 'El tercer habito es lo que realmente hace la diferencia. Pruebalo.',
        cta: 'Comenta cual vas a implementar primero',
        ctaType: 'Comment engagement'
      },
      estimatedDurationSeconds: 50,
      productionNotes: {
        cameraAngles: ['Transiciones entre cada habito'],
        suggestedMusic: 'Musica inspiracional creciente',
        bodyLanguage: ['Energia creciente', 'Enfasis en el tercero']
      },
      viralityScore: {
        score: 9,
        justification: 'Open loop efectivo, contenido de valor, alto engagement potencial'
      },
      targetEmotion: 'Inspiracion',
      hashtags: ['habitos', 'cambidevida', 'motivacion', 'exito']
    }
  ];
}
