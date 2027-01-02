import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { OperationType, getDb, getFirebaseAuth, handleFirestoreError } from '../lib/firebase.ts';
import {
  ActivityLogRecord,
  AdminUserRecord,
  AiCitationObservation,
  ArticleRecord,
  ArticleStatus,
  ArticleVersionRecord,
  AuthorRecord,
  CategoryRecord,
  ContentOpportunityRecord,
  ContentResearchRecord,
  ContentUpdateRecommendation,
  ConversionEventRecord,
  DuplicateCheckReport,
  DuplicateOverrideRecord,
  EditorialCalendarItem,
  IndexingRecord,
  InternalLinkRecommendation,
  KeywordOpportunityRecord,
  SeoSettingsRecord,
  TagRecord,
  TopicRegistryEntry,
  TopicRegistryStatus,
} from '../data/cmsTypes.ts';
import { DEFAULT_SITE_URL } from '../data/seo.ts';
import { buildFingerprintTokens, normalizeTextForMatch, runDuplicateContentCheck } from '../utils/duplicatePrevention.ts';
import { buildArticleCanonicalUrl } from '../utils/seoValidation.ts';
import { countWords, estimateReadingTime, renderSafeMarkdown, slugify } from '../utils/sanitizeHtml.ts';

function safeId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function tsToIso(val: unknown): string | undefined {
  if (!val) return undefined;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const sec = Number((val as { seconds: number }).seconds);
    if (!Number.isNaN(sec)) return new Date(sec * 1000).toISOString();
  }
  return undefined;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

// --- Audit Logging ---
export async function logAdminActivity(
  action: string,
  summary: string,
  targetType = 'system',
  targetId = ''
): Promise<void> {
  const user = (await getFirebaseAuth()).currentUser;
  if (!user) return;
  const logId = safeId('log');
  try {
    await setDoc(doc(await getDb(), 'activityLogs', logId), {
      action: action.slice(0, 80),
      targetType: targetType.slice(0, 60),
      targetId: targetId.slice(0, 128),
      summary: summary.slice(0, 500),
      actorUid: user.uid,
      actorEmail: (user.email || '').slice(0, 254),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Non-fatal logging failure logged cleanly
    console.warn('Activity log write skipped:', err);
  }
}

export async function listActivityLogs(maxItems = 100): Promise<ActivityLogRecord[]> {
  try {
    const q = query(collection(await getDb(), 'activityLogs'), orderBy('createdAt', 'desc'), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        action: String(data.action || ''),
        targetType: String(data.targetType || ''),
        targetId: String(data.targetId || ''),
        summary: String(data.summary || ''),
        actorUid: String(data.actorUid || ''),
        actorEmail: String(data.actorEmail || ''),
        createdAtIso: tsToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'activityLogs');
  }
}

// --- Admin Users ---
export async function listAdminUsers(): Promise<AdminUserRecord[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'adminUsers'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: d.id,
        email: String(data.email || ''),
        displayName: String(data.displayName || ''),
        role: (data.role || 'editor') as AdminUserRecord['role'],
        updatedAtIso: tsToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'adminUsers');
  }
}

// --- Authors, Categories, Tags ---
export async function listAuthors(): Promise<AuthorRecord[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'authors'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        slug: String(data.slug || d.id),
        bio: String(data.bio || ''),
        roleTitle: String(data.roleTitle || ''),
        avatarUrl: String(data.avatarUrl || ''),
        websiteUrl: String(data.websiteUrl || ''),
        updatedAtIso: tsToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'authors');
  }
}

export async function saveAuthor(input: Omit<AuthorRecord, 'id' | 'updatedAtIso'> & { id?: string }): Promise<AuthorRecord> {
  const slug = slugify(input.slug || input.name);
  const id = input.id || slug || safeId('author');
  const ref = doc(await getDb(), 'authors', id);
  const existingSnap = await getDoc(ref);
  try {
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        name: input.name.slice(0, 120),
        slug,
        bio: (input.bio || '').slice(0, 1000),
        roleTitle: (input.roleTitle || '').slice(0, 120),
        avatarUrl: (input.avatarUrl || '').slice(0, 500),
        websiteUrl: (input.websiteUrl || '').slice(0, 500),
        createdAt: existingSnap.data().createdAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        name: input.name.slice(0, 120),
        slug,
        bio: (input.bio || '').slice(0, 1000),
        roleTitle: (input.roleTitle || '').slice(0, 120),
        avatarUrl: (input.avatarUrl || '').slice(0, 500),
        websiteUrl: (input.websiteUrl || '').slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await logAdminActivity('author_saved', `Saved author "${input.name}"`, 'author', id);
    return { ...input, id, slug };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `authors/${id}`);
  }
}

export async function deleteAuthor(id: string): Promise<void> {
  try {
    await deleteDoc(doc(await getDb(), 'authors', id));
    await logAdminActivity('author_deleted', `Deleted author ${id}`, 'author', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `authors/${id}`);
  }
}

export async function listCategories(): Promise<CategoryRecord[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'categories'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        slug: String(data.slug || d.id),
        description: String(data.description || ''),
        clusterKey: (data.clusterKey || 'general') as CategoryRecord['clusterKey'],
        updatedAtIso: tsToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'categories');
  }
}

export async function saveCategory(input: Omit<CategoryRecord, 'id' | 'updatedAtIso'> & { id?: string }): Promise<CategoryRecord> {
  const slug = slugify(input.slug || input.name);
  const id = input.id || slug || safeId('cat');
  const ref = doc(await getDb(), 'categories', id);
  const existingSnap = await getDoc(ref);
  try {
    const payload = {
      name: input.name.slice(0, 80),
      slug,
      description: (input.description || '').slice(0, 500),
      clusterKey: input.clusterKey || 'general',
    };
    if (existingSnap.exists()) {
      await updateDoc(ref, { ...payload, createdAt: existingSnap.data().createdAt, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    await logAdminActivity('category_saved', `Saved category "${input.name}"`, 'category', id);
    return { ...input, id, slug };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `categories/${id}`);
  }
}

export async function deleteCategory(id: string): Promise<void> {
  try {
    await deleteDoc(doc(await getDb(), 'categories', id));
    await logAdminActivity('category_deleted', `Deleted category ${id}`, 'category', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `categories/${id}`);
  }
}

export async function listTags(): Promise<TagRecord[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'tags'), limit(100)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || ''),
        slug: String(data.slug || d.id),
        description: String(data.description || ''),
        updatedAtIso: tsToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tags');
  }
}

export async function saveTag(input: Omit<TagRecord, 'id' | 'updatedAtIso'> & { id?: string }): Promise<TagRecord> {
  const slug = slugify(input.slug || input.name);
  const id = input.id || slug || safeId('tag');
  const ref = doc(await getDb(), 'tags', id);
  const existingSnap = await getDoc(ref);
  try {
    const payload = {
      name: input.name.slice(0, 60),
      slug,
      description: (input.description || '').slice(0, 300),
    };
    if (existingSnap.exists()) {
      await updateDoc(ref, { ...payload, createdAt: existingSnap.data().createdAt, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    await logAdminActivity('tag_saved', `Saved tag "${input.name}"`, 'tag', id);
    return { ...input, id, slug };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tags/${id}`);
  }
}

export async function deleteTag(id: string): Promise<void> {
  try {
    await deleteDoc(doc(await getDb(), 'tags', id));
    await logAdminActivity('tag_deleted', `Deleted tag ${id}`, 'tag', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tags/${id}`);
  }
}

// --- Persistent Content-Topic Registry ---
export async function listTopicRegistry(maxItems = 250): Promise<TopicRegistryEntry[]> {
  try {
    const snap = await getDocs(
      query(collection(await getDb(), 'topicRegistry'), orderBy('updatedAt', 'desc'), limit(maxItems))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        topic: String(data.topic || ''),
        normalizedTitle: String(data.normalizedTitle || ''),
        primaryKeyword: String(data.primaryKeyword || ''),
        normalizedKeyword: String(data.normalizedKeyword || ''),
        secondaryKeywords: Array.isArray(data.secondaryKeywords) ? data.secondaryKeywords : [],
        searchIntent: String(data.searchIntent || ''),
        clusterKey: (data.clusterKey || 'general') as TopicRegistryEntry['clusterKey'],
        status: (data.status || 'discovered') as TopicRegistryStatus,
        linkedArticleId: data.linkedArticleId ? String(data.linkedArticleId) : undefined,
        linkedArticleSlug: data.linkedArticleSlug ? String(data.linkedArticleSlug) : undefined,
        linkedOpportunityId: data.linkedOpportunityId ? String(data.linkedOpportunityId) : undefined,
        rejectionReason: data.rejectionReason ? String(data.rejectionReason) : undefined,
        fingerprintTokens: Array.isArray(data.fingerprintTokens) ? data.fingerprintTokens : [],
        createdAtIso: tsToIso(data.createdAt),
        updatedAtIso: tsToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'topicRegistry');
  }
}

export async function upsertTopicRegistryEntry(input: {
  id?: string;
  topic: string;
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  searchIntent?: string;
  clusterKey?: TopicRegistryEntry['clusterKey'];
  status: TopicRegistryStatus;
  linkedArticleId?: string;
  linkedArticleSlug?: string;
  linkedOpportunityId?: string;
  rejectionReason?: string;
  contentForFingerprint?: string;
}): Promise<string> {
  const id =
    input.id ||
    (input.linkedArticleId ? `art_${slugify(input.linkedArticleId)}` : safeId('topic'));
  const ref = doc(await getDb(), 'topicRegistry', id);
  const existingSnap = await getDoc(ref);
  const payload = stripUndefined({
    topic: input.topic.slice(0, 240),
    normalizedTitle: normalizeTextForMatch(input.topic).slice(0, 240) || 'untitled',
    primaryKeyword: (input.primaryKeyword || '').slice(0, 120),
    normalizedKeyword: normalizeTextForMatch(input.primaryKeyword || '').slice(0, 120),
    secondaryKeywords: (input.secondaryKeywords || []).slice(0, 25),
    searchIntent: (input.searchIntent || 'informational').slice(0, 40),
    clusterKey: input.clusterKey || 'general',
    status: input.status,
    linkedArticleId: input.linkedArticleId ? input.linkedArticleId.slice(0, 128) : undefined,
    linkedArticleSlug: input.linkedArticleSlug ? input.linkedArticleSlug.slice(0, 160) : undefined,
    linkedOpportunityId: input.linkedOpportunityId ? input.linkedOpportunityId.slice(0, 128) : undefined,
    rejectionReason: input.rejectionReason ? input.rejectionReason.slice(0, 500) : undefined,
    fingerprintTokens: buildFingerprintTokens(
      input.topic,
      input.primaryKeyword,
      input.secondaryKeywords,
      input.contentForFingerprint
    ),
  });
  try {
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...payload,
        createdAt: existingSnap.data().createdAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `topicRegistry/${id}`);
  }
}

export async function deleteTopicRegistryEntry(id: string): Promise<void> {
  try {
    await deleteDoc(doc(await getDb(), 'topicRegistry', id));
    await logAdminActivity('topic_registry_deleted', `Removed topic registry entry ${id}`, 'topic_registry', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `topicRegistry/${id}`);
  }
}

// --- Articles ---
function mapArticleDoc(id: string, data: Record<string, unknown>): ArticleRecord {
  return {
    id,
    title: String(data.title || ''),
    slug: String(data.slug || id),
    excerpt: String(data.excerpt || ''),
    contentMarkdown: String(data.contentMarkdown || ''),
    contentHtml: String(data.contentHtml || ''),
    status: (data.status || 'draft') as ArticleStatus,
    primaryKeyword: String(data.primaryKeyword || ''),
    secondaryKeywords: Array.isArray(data.secondaryKeywords) ? (data.secondaryKeywords as string[]) : [],
    searchIntent: (data.searchIntent || 'informational') as ArticleRecord['searchIntent'],
    clusterKey: (data.clusterKey || 'general') as ArticleRecord['clusterKey'],
    authorSlug: String(data.authorSlug || ''),
    authorName: String(data.authorName || ''),
    categorySlug: String(data.categorySlug || ''),
    categoryName: String(data.categoryName || ''),
    tagSlugs: Array.isArray(data.tagSlugs) ? (data.tagSlugs as string[]) : [],
    recommendedToolIds: Array.isArray(data.recommendedToolIds)
      ? (data.recommendedToolIds as ArticleRecord['recommendedToolIds'])
      : [],
    relatedArticleSlugs: Array.isArray(data.relatedArticleSlugs)
      ? (data.relatedArticleSlugs as string[])
      : [],
    featuredImageUrl: String(data.featuredImageUrl || ''),
    featuredImageAlt: String(data.featuredImageAlt || ''),
    featuredImageCaption: String(data.featuredImageCaption || ''),
    faqs: Array.isArray(data.faqs) ? (data.faqs as ArticleRecord['faqs']) : [],
    sources: Array.isArray(data.sources) ? (data.sources as ArticleRecord['sources']) : [],
    seoTitle: String(data.seoTitle || ''),
    metaDescription: String(data.metaDescription || ''),
    canonicalUrl: String(data.canonicalUrl || ''),
    ogTitle: String(data.ogTitle || ''),
    ogDescription: String(data.ogDescription || ''),
    ogImageUrl: String(data.ogImageUrl || ''),
    noindex: Boolean(data.noindex),
    faqSchemaEligible: Boolean(data.faqSchemaEligible),
    readingTimeMinutes: Number(data.readingTimeMinutes || 1),
    wordCount: Number(data.wordCount || 0),
    version: Number(data.version || 1),
    aiGenerated: Boolean(data.aiGenerated),
    humanApprovedBy: String(data.humanApprovedBy || ''),
    humanApprovedAt: String(data.humanApprovedAt || ''),
    scheduledAt: String(data.scheduledAt || ''),
    publishedAt: String(data.publishedAt || ''),
    qualityAudit: (data.qualityAudit as ArticleRecord['qualityAudit']) || null,
    duplicateCheck: (data.duplicateCheck as DuplicateCheckReport) || null,
    duplicateOverride: (data.duplicateOverride as DuplicateOverrideRecord) || null,
    ownerUid: String(data.ownerUid || ''),
    createdAtIso: tsToIso(data.createdAt),
    updatedAtIso: tsToIso(data.updatedAt),
  };
}

export async function listPublishedArticles(maxItems = 50): Promise<ArticleRecord[]> {
  try {
    const q = query(
      collection(await getDb(), 'articles'),
      where('status', '==', 'published'),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapArticleDoc(d.id, d.data()))
      .sort((a, b) => (b.publishedAt || b.updatedAtIso || '').localeCompare(a.publishedAt || a.updatedAtIso || ''));
  } catch {
    // Public blog must gracefully fall back to empty state when offline/unseeded.
    return [];
  }
}

export async function getPublishedArticleBySlug(slug: string): Promise<ArticleRecord | null> {
  const clean = slugify(slug);
  if (!clean) return null;
  try {
    const q = query(
      collection(await getDb(), 'articles'),
      where('slug', '==', clean),
      where('status', '==', 'published'),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    return mapArticleDoc(snap.docs[0].id, snap.docs[0].data());
  } catch {
    return null;
  }
}

export async function listAllArticlesAdmin(maxItems = 200): Promise<ArticleRecord[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'articles'), limit(maxItems)));
    return snap.docs
      .map((d) => mapArticleDoc(d.id, d.data()))
      .sort((a, b) => (b.updatedAtIso || '').localeCompare(a.updatedAtIso || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'articles');
  }
}

export async function getArticleByIdAdmin(id: string): Promise<ArticleRecord | null> {
  try {
    const snap = await getDoc(doc(await getDb(), 'articles', id));
    if (!snap.exists()) return null;
    return mapArticleDoc(snap.id, snap.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `articles/${id}`);
  }
}

function mapArticleStatusToTopicStatus(status: ArticleStatus): TopicRegistryStatus {
  if (status === 'draft') return 'drafted';
  if (status === 'in_review') return 'reviewing';
  return status;
}

export async function saveArticleAdmin(
  draft: Partial<ArticleRecord> & { title: string; slug: string; status: ArticleStatus },
  options?: { changeNote?: string; createVersionSnapshot?: boolean }
): Promise<ArticleRecord> {
  const user = (await getFirebaseAuth()).currentUser;
  if (!user) throw new Error('Administrator authentication is required.');

  const cleanSlug = slugify(draft.slug || draft.title) || safeId('article');
  const id = draft.id || cleanSlug;
  const ref = doc(await getDb(), 'articles', id);
  const existingSnap = await getDoc(ref);
  const nowIso = new Date().toISOString();

  const contentMarkdown = (draft.contentMarkdown || '').slice(0, 180000);
  const contentHtml = renderSafeMarkdown(contentMarkdown).slice(0, 240000);
  const wordCount = countWords(contentMarkdown);
  const readingTimeMinutes = estimateReadingTime(contentMarkdown);
  const nextVersion = existingSnap.exists() ? Number(existingSnap.data().version || 1) + 1 : 1;

  const isPublishing = draft.status === 'published';
  const existingPublishedAt = existingSnap.exists() ? String(existingSnap.data().publishedAt || '') : '';
  const publishedAt = isPublishing ? existingPublishedAt || nowIso : existingPublishedAt;

  const canonicalUrl =
    draft.canonicalUrl?.trim() || buildArticleCanonicalUrl(cleanSlug, DEFAULT_SITE_URL);

  const payload = stripUndefined({
    title: draft.title.slice(0, 200),
    slug: cleanSlug.slice(0, 160),
    excerpt: (draft.excerpt || '').slice(0, 600),
    contentMarkdown,
    contentHtml,
    status: draft.status,
    primaryKeyword: (draft.primaryKeyword || '').slice(0, 120),
    secondaryKeywords: (draft.secondaryKeywords || []).slice(0, 25),
    searchIntent: draft.searchIntent || 'informational',
    clusterKey: draft.clusterKey || 'general',
    authorSlug: (draft.authorSlug || '').slice(0, 120),
    authorName: (draft.authorName || 'VidForge Editorial').slice(0, 120),
    categorySlug: (draft.categorySlug || '').slice(0, 100),
    categoryName: (draft.categoryName || '').slice(0, 80),
    tagSlugs: (draft.tagSlugs || []).slice(0, 20),
    recommendedToolIds: (draft.recommendedToolIds || []).slice(0, 10),
    relatedArticleSlugs: (draft.relatedArticleSlugs || []).slice(0, 12),
    featuredImageUrl: (draft.featuredImageUrl || '').slice(0, 500),
    featuredImageAlt: (draft.featuredImageAlt || '').slice(0, 300),
    featuredImageCaption: (draft.featuredImageCaption || '').slice(0, 300),
    faqs: (draft.faqs || []).slice(0, 25),
    sources: (draft.sources || []).slice(0, 40),
    seoTitle: (draft.seoTitle || draft.title).slice(0, 120),
    metaDescription: (draft.metaDescription || draft.excerpt || '').slice(0, 320),
    canonicalUrl: canonicalUrl.slice(0, 500),
    ogTitle: (draft.ogTitle || draft.seoTitle || draft.title).slice(0, 120),
    ogDescription: (draft.ogDescription || draft.metaDescription || draft.excerpt || '').slice(0, 320),
    ogImageUrl: (draft.ogImageUrl || draft.featuredImageUrl || '').slice(0, 500),
    noindex: Boolean(draft.noindex),
    faqSchemaEligible: Boolean(draft.faqSchemaEligible),
    readingTimeMinutes,
    wordCount,
    version: nextVersion,
    aiGenerated: Boolean(draft.aiGenerated),
    humanApprovedBy: (draft.humanApprovedBy || '').slice(0, 254),
    humanApprovedAt: (draft.humanApprovedAt || '').slice(0, 60),
    scheduledAt: (draft.scheduledAt || '').slice(0, 60),
    publishedAt: publishedAt.slice(0, 60),
    qualityAudit: draft.qualityAudit ?? undefined,
    duplicateCheck: draft.duplicateCheck ?? undefined,
    duplicateOverride: draft.duplicateOverride ?? undefined,
    ownerUid: existingSnap.exists() ? String(existingSnap.data().ownerUid || user.uid) : user.uid,
  });

  try {
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...payload,
        createdAt: existingSnap.data().createdAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Save immutable version snapshot
    if (options?.createVersionSnapshot !== false) {
      await setDoc(doc(await getDb(), 'articles', id, 'versions', `v${nextVersion}`), {
        version: nextVersion,
        title: draft.title.slice(0, 200),
        excerpt: (draft.excerpt || '').slice(0, 600),
        contentMarkdown,
        status: draft.status,
        changeNote: (options?.changeNote || `Saved version ${nextVersion} (${draft.status})`).slice(0, 300),
        savedByEmail: (user.email || '').slice(0, 254),
        createdAt: serverTimestamp(),
      });
    }

    // Keep persistent content-topic registry synchronized with article lifecycle
    await upsertTopicRegistryEntry({
      topic: draft.title,
      primaryKeyword: draft.primaryKeyword,
      secondaryKeywords: draft.secondaryKeywords,
      searchIntent: draft.searchIntent,
      clusterKey: draft.clusterKey,
      status: mapArticleStatusToTopicStatus(draft.status),
      linkedArticleId: id,
      linkedArticleSlug: cleanSlug,
      contentForFingerprint: contentMarkdown,
    });

    // Ensure indexing record exists for published articles
    if (draft.status === 'published') {
      await setDoc(
        doc(await getDb(), 'indexingRecords', id),
        {
          articleId: id,
          url: canonicalUrl,
          slug: cleanSlug,
          status: 'published',
          inSitemap: false,
          sitemapSubmitted: false,
          warnings: [
            'Published in Firestore. Rebuild/prerender on Netlify to update static HTML, sitemap.xml, and feed.xml.',
          ],
          notes: 'Awaiting prerender deploy and Google Search Console inspection.',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }

    await logAdminActivity(
      draft.status === 'published' ? 'article_published' : 'article_saved',
      `${existingSnap.exists() ? 'Updated' : 'Created'} article "${draft.title}" (status: ${draft.status}, v${nextVersion})`,
      'article',
      id
    );

    return mapArticleDoc(id, { ...payload, createdAt: nowIso, updatedAt: nowIso });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `articles/${id}`);
  }
}

export async function listArticleVersions(articleId: string): Promise<ArticleVersionRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(await getDb(), 'articles', articleId, 'versions'), orderBy('version', 'desc'), limit(30))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        version: Number(data.version || 1),
        title: String(data.title || ''),
        excerpt: String(data.excerpt || ''),
        contentMarkdown: String(data.contentMarkdown || ''),
        status: String(data.status || 'draft'),
        changeNote: String(data.changeNote || ''),
        savedByEmail: String(data.savedByEmail || ''),
        createdAtIso: tsToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `articles/${articleId}/versions`);
  }
}

export async function deleteArticleAdmin(id: string, title: string): Promise<void> {
  try {
    await deleteDoc(doc(await getDb(), 'articles', id));
    await logAdminActivity('article_deleted', `Deleted article "${title}"`, 'article', id);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `articles/${id}`);
  }
}

export async function runDuplicateCheckAgainstDatabase(candidate: {
  excludeArticleId?: string;
  title: string;
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  searchIntent?: string;
  clusterKey?: string;
  contentMarkdown?: string;
}): Promise<DuplicateCheckReport> {
  const [articles, registry, settings] = await Promise.all([
    listAllArticlesAdmin(200),
    listTopicRegistry(300),
    getSeoSettings(),
  ]);
  return runDuplicateContentCheck(candidate, articles, registry, {
    warnScore: settings.duplicateWarnThreshold || 40,
    blockScore: settings.duplicateBlockThreshold || 68,
  });
}

// --- Opportunities & Keywords ---
export async function listContentOpportunities(maxItems = 150): Promise<ContentOpportunityRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(await getDb(), 'contentOpportunities'), orderBy('priorityScore', 'desc'), limit(maxItems))
    );
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ContentOpportunityRecord, 'id'>),
      id: d.id,
      updatedAtIso: tsToIso(d.data().updatedAt),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'contentOpportunities');
  }
}

export async function saveContentOpportunity(
  opp: Omit<ContentOpportunityRecord, 'id'> & { id?: string }
): Promise<ContentOpportunityRecord> {
  const id = opp.id || safeId('opp');
  const ref = doc(await getDb(), 'contentOpportunities', id);
  const existingSnap = await getDoc(ref);
  try {
    const payload = stripUndefined({
      ...opp,
      topic: opp.topic.slice(0, 200),
    });
    if (existingSnap.exists()) {
      await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    }
    return { ...opp, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `contentOpportunities/${id}`);
  }
}

export async function listKeywordOpportunities(maxItems = 200): Promise<KeywordOpportunityRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(await getDb(), 'keywordOpportunities'), orderBy('updatedAt', 'desc'), limit(maxItems))
    );
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<KeywordOpportunityRecord, 'id'>),
      id: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'keywordOpportunities');
  }
}

export async function saveKeywordOpportunity(
  kw: Omit<KeywordOpportunityRecord, 'id'> & { id?: string }
): Promise<KeywordOpportunityRecord> {
  const id = kw.id || safeId('kw');
  try {
    await setDoc(
      doc(await getDb(), 'keywordOpportunities', id),
      stripUndefined({
        ...kw,
        keyword: kw.keyword.slice(0, 140),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
    return { ...kw, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `keywordOpportunities/${id}`);
  }
}

export async function deleteKeywordOpportunity(id: string): Promise<void> {
  try {
    await deleteDoc(doc(await getDb(), 'keywordOpportunities', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `keywordOpportunities/${id}`);
  }
}

// --- Research Briefs ---
export async function saveContentResearch(rec: Omit<ContentResearchRecord, 'id'>): Promise<string> {
  const id = safeId('res');
  try {
    await setDoc(doc(await getDb(), 'contentResearch', id), {
      ...stripUndefined(rec as unknown as Record<string, unknown>),
      topic: rec.topic.slice(0, 240),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `contentResearch/${id}`);
  }
}

// --- Indexing Records ---
export async function listIndexingRecords(): Promise<IndexingRecord[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'indexingRecords'), limit(200)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        articleId: String(data.articleId || d.id),
        url: String(data.url || ''),
        slug: String(data.slug || ''),
        status: (data.status || 'unknown') as IndexingRecord['status'],
        httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : null,
        inSitemap: Boolean(data.inSitemap),
        sitemapSubmitted: Boolean(data.sitemapSubmitted),
        canonicalOk: typeof data.canonicalOk === 'boolean' ? data.canonicalOk : null,
        robotsOk: typeof data.robotsOk === 'boolean' ? data.robotsOk : null,
        structuredDataOk: typeof data.structuredDataOk === 'boolean' ? data.structuredDataOk : null,
        hasInitialHtmlContent:
          typeof data.hasInitialHtmlContent === 'boolean' ? data.hasInitialHtmlContent : null,
        lastCrawlTime: data.lastCrawlTime ? String(data.lastCrawlTime) : undefined,
        lastInspectedAt: data.lastInspectedAt ? String(data.lastInspectedAt) : undefined,
        lastCheckedAt: tsToIso(data.lastCheckedAt) || tsToIso(data.updatedAt),
        warnings: Array.isArray(data.warnings) ? (data.warnings as string[]) : [],
        notes: String(data.notes || ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'indexingRecords');
  }
}

export async function saveIndexingRecord(rec: IndexingRecord): Promise<void> {
  try {
    await setDoc(
      doc(await getDb(), 'indexingRecords', rec.id),
      stripUndefined({
        ...rec,
        lastCheckedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `indexingRecords/${rec.id}`);
  }
}

// --- Editorial Calendar ---
export async function listEditorialCalendar(): Promise<EditorialCalendarItem[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'editorialCalendar'), limit(200)));
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<EditorialCalendarItem, 'id'>),
      id: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'editorialCalendar');
  }
}

export async function saveEditorialCalendarItem(
  item: Omit<EditorialCalendarItem, 'id'> & { id?: string }
): Promise<EditorialCalendarItem> {
  const id = item.id || safeId('cal');
  try {
    await setDoc(
      doc(await getDb(), 'editorialCalendar', id),
      stripUndefined({
        ...item,
        title: item.title.slice(0, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
    return { ...item, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `editorialCalendar/${id}`);
  }
}

export async function deleteEditorialCalendarItem(id: string): Promise<void> {
  try {
    await deleteDoc(doc(await getDb(), 'editorialCalendar', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `editorialCalendar/${id}`);
  }
}

// --- Content Update Recommendations ---
export async function listContentUpdateRecommendations(): Promise<ContentUpdateRecommendation[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'contentUpdateRecommendations'), limit(150)));
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<ContentUpdateRecommendation, 'id'>),
      id: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'contentUpdateRecommendations');
  }
}

export async function saveContentUpdateRecommendation(
  rec: Omit<ContentUpdateRecommendation, 'id'> & { id?: string }
): Promise<ContentUpdateRecommendation> {
  const id = rec.id || safeId('upd');
  try {
    await setDoc(
      doc(await getDb(), 'contentUpdateRecommendations', id),
      stripUndefined({
        ...rec,
        articleTitle: rec.articleTitle.slice(0, 200),
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
    return { ...rec, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `contentUpdateRecommendations/${id}`);
  }
}

// --- Internal Link Recommendations ---
export async function listInternalLinkRecommendations(): Promise<InternalLinkRecommendation[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'internalLinkRecommendations'), limit(200)));
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<InternalLinkRecommendation, 'id'>),
      id: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'internalLinkRecommendations');
  }
}

export async function saveInternalLinkRecommendation(
  rec: Omit<InternalLinkRecommendation, 'id'> & { id?: string }
): Promise<InternalLinkRecommendation> {
  const id = rec.id || safeId('lnk');
  try {
    await setDoc(
      doc(await getDb(), 'internalLinkRecommendations', id),
      stripUndefined({
        ...rec,
        destinationUrl: rec.destinationUrl.slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      { merge: true }
    );
    return { ...rec, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `internalLinkRecommendations/${id}`);
  }
}

// --- Conversion Events (Admin read) ---
export async function listConversionEvents(maxItems = 500): Promise<ConversionEventRecord[]> {
  try {
    const snap = await getDocs(
      query(collection(await getDb(), 'conversionEvents'), orderBy('createdAt', 'desc'), limit(maxItems))
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        articleSlug: String(data.articleSlug || ''),
        toolId: String(data.toolId || 'none'),
        eventType: data.eventType as ConversionEventRecord['eventType'],
        createdAtIso: tsToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'conversionEvents');
  }
}

// --- AI Citation Observations ---
export async function listAiCitationObservations(): Promise<AiCitationObservation[]> {
  try {
    const snap = await getDocs(query(collection(await getDb(), 'aiCitationObservations'), limit(100)));
    return snap.docs.map((d) => ({
      ...(d.data() as Omit<AiCitationObservation, 'id'>),
      id: d.id,
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'aiCitationObservations');
  }
}

export async function saveAiCitationObservation(
  obs: Omit<AiCitationObservation, 'id'>
): Promise<AiCitationObservation> {
  const id = safeId('cit');
  try {
    await setDoc(doc(await getDb(), 'aiCitationObservations', id), {
      ...obs,
      createdAt: serverTimestamp(),
    });
    return { ...obs, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `aiCitationObservations/${id}`);
  }
}

// --- SEO Settings ---
const DEFAULT_SEO_SETTINGS: SeoSettingsRecord = {
  siteUrl: DEFAULT_SITE_URL,
  defaultAuthorName: 'VidForge Editorial',
  defaultOgImageUrl: `${DEFAULT_SITE_URL}/pwa-512x512.png`,
  duplicateWarnThreshold: 40,
  duplicateBlockThreshold: 68,
  requireHumanApproval: true,
};

export async function getSeoSettings(): Promise<SeoSettingsRecord> {
  try {
    const snap = await getDoc(doc(await getDb(), 'seoSettings', 'global'));
    if (!snap.exists()) return DEFAULT_SEO_SETTINGS;
    return { ...DEFAULT_SEO_SETTINGS, ...(snap.data() as Partial<SeoSettingsRecord>) };
  } catch {
    return DEFAULT_SEO_SETTINGS;
  }
}

export async function saveSeoSettings(settings: SeoSettingsRecord): Promise<void> {
  try {
    await setDoc(doc(await getDb(), 'seoSettings', 'global'), {
      siteUrl: settings.siteUrl.slice(0, 300),
      defaultAuthorName: settings.defaultAuthorName.slice(0, 120),
      defaultOgImageUrl: settings.defaultOgImageUrl.slice(0, 500),
      duplicateWarnThreshold: Math.max(20, Math.min(85, Number(settings.duplicateWarnThreshold) || 40)),
      duplicateBlockThreshold: Math.max(40, Math.min(95, Number(settings.duplicateBlockThreshold) || 68)),
      requireHumanApproval: Boolean(settings.requireHumanApproval),
      updatedAt: serverTimestamp(),
    });
    await logAdminActivity('seo_settings_updated', 'Updated global SEO and duplicate-prevention policy settings.', 'seoSettings', 'global');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seoSettings/global');
  }
}
