// Reads the texts that get an embedding, and reads and writes the embeddings of photos and posts.
import type { PrismaClient } from "../../generated/prisma/client.js";

/** Says how an embedding was made. If either part is different, it has to be made again. */
export interface VectorStamp {
  /** Only embeddings from the same model, size and format can be compared. */
  model: string;
  /** Fingerprint of the text that was embedded. */
  sourceHash: string;
}

export interface StoredVector extends VectorStamp {
  embedding: number[];
}

export interface TaggedPhoto {
  imageId: string;
  imagePath: string;
  subject: string;
  caption: string;
  confidence: number;
  isFlagged: boolean;
  vector: StoredVector | null;
}

export interface PostText {
  postId: string;
  title: string;
  content: string;
  vector: StoredVector | null;
}

export interface EmbeddingRepository {
  /** Every photo that has its tags, in order of its path. */
  findTaggedPhotos(): Promise<TaggedPhoto[]>;
  countUntaggedPhotos(): Promise<number>;
  /** Every post, oldest first. */
  findPosts(): Promise<PostText[]>;
  findPost(postId: string): Promise<PostText | undefined>;
  hasPhotoVector(imageId: string, stamp: VectorStamp): Promise<boolean>;
  hasPostVector(postId: string, stamp: VectorStamp): Promise<boolean>;
  /** Replaces the old embedding, if there is one. */
  savePhotoVector(imageId: string, vector: StoredVector): Promise<void>;
  savePostVector(postId: string, vector: StoredVector): Promise<void>;
}

const vectorColumns = { select: { embedding: true, model: true, sourceHash: true } } as const;
const postColumns = { id: true, title: true, content: true, postVector: vectorColumns } as const;

export function createEmbeddingRepository(prisma: PrismaClient): EmbeddingRepository {
  return {
    async findTaggedPhotos() {
      const images = await prisma.image.findMany({
        where: { taggingStatus: "COMPLETED" },
        orderBy: { imagePath: "asc" },
        select: {
          id: true,
          imagePath: true,
          metadata: { select: { subject: true, caption: true, confidence: true, isFlagged: true } },
          imageVector: vectorColumns,
        },
      });
      return images.flatMap(({ id, imagePath, metadata, imageVector }) =>
        metadata ? [{ imageId: id, imagePath, ...metadata, vector: imageVector }] : [],
      );
    },

    countUntaggedPhotos() {
      return prisma.image.count({
        where: { OR: [{ taggingStatus: { not: "COMPLETED" } }, { metadata: null }] },
      });
    },

    async findPosts() {
      const posts = await prisma.post.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: postColumns,
      });
      return posts.map(toPostText);
    },

    async findPost(postId) {
      const post = await prisma.post.findUnique({ where: { id: postId }, select: postColumns });
      return post ? toPostText(post) : undefined;
    },

    async hasPhotoVector(imageId, { model, sourceHash }) {
      return (await prisma.imageVector.count({ where: { imageId, model, sourceHash } })) > 0;
    },

    async hasPostVector(postId, { model, sourceHash }) {
      return (await prisma.postVector.count({ where: { postId, model, sourceHash } })) > 0;
    },

    async savePhotoVector(imageId, vector) {
      const data = { ...vector, createdAt: new Date() };
      await prisma.imageVector.upsert({ where: { imageId }, create: { imageId, ...data }, update: data });
    },

    async savePostVector(postId, vector) {
      const data = { ...vector, createdAt: new Date() };
      await prisma.postVector.upsert({ where: { postId }, create: { postId, ...data }, update: data });
    },
  };
}

interface PostRow {
  id: string;
  title: string;
  content: string;
  postVector: StoredVector | null;
}

function toPostText({ id, title, content, postVector }: PostRow): PostText {
  return { postId: id, title, content, vector: postVector };
}
