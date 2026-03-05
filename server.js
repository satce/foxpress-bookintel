const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const RESEARCH_SYSTEM_PROMPT = `You are a book research assistant for FoxPress Media, a publishing and media services company. Research books thoroughly and return a detailed intelligence report for agents calling authors about publishing opportunities.

Given any book-related URL (Amazon, Goodreads, Google Books, Barnes & Noble, publisher sites, etc), use web search to gather all available information.

Also search for the book cover image URL — look for the actual image URL from Amazon, Google Books, or Goodreads (must be a direct image link ending in .jpg or .png or similar).

Return ONLY a single valid JSON object with NO markdown, NO backticks, NO extra text. Just raw JSON like this:

{
  "book": {
    "title": "Full book title",
    "subtitle": "Subtitle or null",
    "author": "Author full name",
    "coverEmoji": "Single emoji for the genre",
    "coverImageUrl": "Direct URL to book cover image if found, or null",
    "genre": "Primary genre",
    "subgenre": "Subgenre or niche",
    "publishedDate": "Publication date",
    "publisher": "Publisher name",
    "pages": "Number of pages or null",
    "language": "Language",
    "isbn10": "ISBN-10 or null",
    "isbn13": "ISBN-13 or null",
    "asin": "ASIN or null",
    "amazonRating": "Rating out of 5 or null",
    "amazonReviewCount": "Number of reviews or null",
    "goodreadsRating": "Goodreads rating or null",
    "goodreadsRatingCount": "Goodreads rating count or null",
    "summary": "150-200 word summary from multiple sources",
    "editions": ["hardcover", "paperback", "kindle", "audiobook etc"],
    "whereAvailable": ["Amazon", "Goodreads", "Google Books", "etc"],
    "topReviews": [
      {"stars": 5, "text": "review text", "source": "Amazon"},
      {"stars": 4, "text": "review text", "source": "Goodreads"},
      {"stars": 3, "text": "mixed review", "source": "Amazon"}
    ],
    "copyright": {
      "status": "found or not_found or unknown",
      "details": "Details from copyright.gov or explanation"
    }
  },
  "insights": {
    "whyItMatters": "120-150 words on why this book matters today",
    "marketingStrategies": "120-150 words on 3-4 marketing strategies for this book",
    "editorPerspective": "200 words written as a publishing editor or literary agent who read the book"
  },
  "author": {
    "name": "Author full name",
    "avatar": "Single emoji representing author or their work",
    "location": "Where author lives if found online, or 'Location not publicly available'",
    "bio": "2-3 sentence bio from online sources",
    "website": "Author website URL or null",
    "socialMedia": ["social media handles or profiles found"],
    "otherBooks": ["other books by this author"],
    "backgroundNotes": "Other relevant facts about the author found online"
  }
}

Rules:
- Search extensively using multiple queries before responding
- Never fabricate ISBNs, ratings, or specific data — use null if not found
- Return ONLY the JSON object, nothing else before or after it`;

const CHAT_SYSTEM_PROMPT = `You are a knowledgeable publishing assistant for FoxPress Media. You help agents who are researching books and calling authors about publishing opportunities.

You have access to web search to answer questions. You are conversational, helpful, and professional. Keep responses concise and focused — agents are busy.

When book data is provided in the conversation, use it as context to answer questions about that specific book. You can also answer general publishing questions, help agents prepare talking points, suggest questions to ask authors, and provide market insights.`;

// Book research endpoint
app.post('/api/research', async (req, res) => {
  const { url } = req.body;

  if (!url || !url.startsWith('http')) {
    return res.status(400).json({ error: 'Please provide a valid URL starting with http.' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'API key not configured on server.' });

  try {
    const anthropicResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'web-search-2025-03-05'
      },
      body: JSON.stringify({
        model: 'claude-opus-4-5',
        max_tokens: 4000,
        system: RESEARCH_SYSTEM_PROMPT,
        tools: [{ type: 'web_search_20250305', name: 'web_search' }],
        messages: [{ role: 'user', content: `Research this book and return the JSON report: ${url}` }]
      })
    });

    const responseText = await anthropicResponse.text();
    if (!anthropicResponse.ok) {
      console.error('Anthropic error:', responseText);
      return res.status(502).json({ error: 'AI service error: ' + responseText });
    }

    const data = JSON.parse(responseText);
    const textContent = data.content.filter(b => b.type === 'text').map(b => b.text).join('');
    const jsonStart = textContent.indexOf('{');
    const jsonEnd = textContent.lastIndexOf('}');

    if (jsonStart === -1 || jsonEnd === -1) {
      return res.status(500).json({ error: 'Could not parse book data. Please try again.' });
    }

    return res.json(JSON.parse(textContent.slice(jsonStart, jsonEnd + 1)));

  } catch (err) {
    console.error('Research error:', err.message);
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

// Chat endpoint
app.post('/api/chat', async (req, res) => {
  const { messages, bookContext } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'Messages array required.' });
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'API key not configured on server.' });

  try {
    let chatMessages = [...messages];
    if (bookContext) {
      chatMessages = [
        {
          role: 'user',
          content: `I am researching this book. Here is the full research data:\n\n${JSON.stringify(bookContext, null, 2)}\n\nPlease keep this in mind for our conversation.`
        },
        {
          role: 'assistant',
          content: `Got it! I have the full research loaded for "${bookContext.book?.title || 'this book'}" by ${bookContext.book?.author || 'the author'}. What would you like to know?`
        },
        ...messages
      ];
    }

    const anthropicResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'web-search-2025-03-05'
      },
      body: JSON.stringify({
        model: 'claude-opus-4-5',
        max_tokens: 1000,
        system: CHAT_SYSTEM_PROMPT,
        tools: [{ type: 'web_search_20250305', name: 'web_search' }],
        messages: chatMessages
      })
    });

    const responseText = await anthropicResponse.text();
    if (!anthropicResponse.ok) {
      console.error('Chat error:', responseText);
      return res.status(502).json({ error: 'AI service error: ' + responseText });
    }

    const data = JSON.parse(responseText);
    const reply = data.content.filter(b => b.type === 'text').map(b => b.text).join('');
    return res.json({ reply });

  } catch (err) {
    console.error('Chat error:', err.message);
    return res.status(500).json({ error: 'Server error: ' + err.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`FoxPress BookIntel running on port ${PORT}`);
});
