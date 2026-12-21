import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import mammoth from 'mammoth';

// Bundled locally by Vite (served from the app's own origin, not fetched
// externally) - no egress permission needed, no Runs-on-Atlassian impact.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function readAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
        reader.readAsArrayBuffer(file);
    });
}

function readAsText(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
        reader.readAsText(file);
    });
}

async function extractPdfText(file) {
    const buffer = await readAsArrayBuffer(file);
    const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
    const pageTexts = [];
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        const page = await pdf.getPage(pageNum);
        const content = await page.getTextContent();
        pageTexts.push(content.items.map((item) => item.str ?? '').join(' '));
    }
    return pageTexts.join('\n\n').trim();
}

async function extractDocxText(file) {
    const buffer = await readAsArrayBuffer(file);
    const result = await mammoth.extractRawText({ arrayBuffer: buffer });
    return result.value.trim();
}

// A single entry point so the caller never has to know which parser a given
// file needs - .txt/.md/.markdown (and anything unrecognized) fall back to
// plain-text reading, same as before this feature existed.
export async function extractDocumentText(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) {
        const text = await extractPdfText(file);
        if (!text) {
            throw new Error('This PDF has no extractable text (it may be a scanned image) - try pasting its text instead.');
        }
        return text;
    }
    if (name.endsWith('.docx')) {
        return extractDocxText(file);
    }
    if (name.endsWith('.doc')) {
        throw new Error('The older .doc format isn\'t supported - save it as .docx (or .pdf) and try again.');
    }
    return readAsText(file);
}
