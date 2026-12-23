// Lets the commands take the name of a demo post, such as "how-red-foxes-hunt-in-winter".
import { loadDataset } from "../services/dataset.js";

/** The database does not store the names. They only exist in the demo data. Anything else is taken as an id. */
export async function toPostId(slugOrId: string): Promise<string> {
  const { posts } = await loadDataset("data");
  return posts.find(({ slug }) => slug === slugOrId)?.id ?? slugOrId;
}
