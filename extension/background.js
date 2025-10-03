// Listen for messages from popup or content scripts
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.type === "SUMMARIZE_PAGE") {
    handleSummarizePage(sender.tab.id);
    return true; // Keep message channel open for async response
  }
});

// Main handler for summarization
async function handleSummarizePage(tabId) {
  try {
    // Execute script in the tab to extract page text
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => document.body?.innerText || "EMPTY"
    });

    const pageText = results?.[0]?.result || "";

    if (!pageText || pageText === "EMPTY") {
      sendSummaryResult("Failed to read page text.");
      return;
    }

    // Get backend host from storage (or default)
    const { database_host } = await chrome.storage.local.get(["database_host"]);
    const host = database_host || "127.0.0.1";

    // Call backend with streaming response
    const response = await fetch(`http://${host}:7864/summarize_stream_status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: pageText })
    });

    if (!response.body) {
      sendSummaryResult("No response from backend.");
      return;
    }

    // Stream summary chunks
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullSummary = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      fullSummary += chunk;

      // Send chunk progress to popup
      chrome.runtime.sendMessage({
        type: "SUMMARY_PROGRESS",
        chunk
      });
    }

    // Send final summary
    chrome.runtime.sendMessage({
      type: "SUMMARY_DONE",
      summary: fullSummary
    });

  } catch (err) {
    sendSummaryResult("Error during summarization: " + err.message);
  }
}

// Helper to send error or final messages
function sendSummaryResult(message) {
  chrome.runtime.sendMessage({
    type: "SUMMARY_RESULT",
    summary: message
  });
}
