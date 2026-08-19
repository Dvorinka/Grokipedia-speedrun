import type { Article } from "@/lib/api";
import { getArticle } from "@/lib/api";
import { ArticlePageShell } from "@/components/article-page-shell";

type ArticlePageProps = {
  params: {
    slug: string;
  };
};

export default async function ArticlePage(props: ArticlePageProps) {
  const article = await loadArticle(props.params.slug);
  return <ArticlePageShell article={article} />;
}

async function loadArticle(slug: string): Promise<Article> {
  try {
    return await getArticle(slug);
  } catch (err) {
    throw err;
  }
}
