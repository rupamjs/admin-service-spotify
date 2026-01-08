import type { Request } from "express"
import TryCatch from "./TryCatch.js"
import { v2 as cloudinary } from "cloudinary"
import { sql } from "./config/db.js"
import getBuffer from "./config/dataUri.js"
import { redisClient } from "./index.js"

interface AuthenticatedRequest extends Request {
  user?: {
    _id: string
    role: string
  }
}

/* ===================== ADD ALBUM ===================== */
export const addAlbum = TryCatch(async (req: AuthenticatedRequest, res) => {
  if (req.user?.role !== "admin") return res.status(401).json({ message: "You are not an admin" })

  const file = req.file
  if (!file) return res.status(400).json({ message: "No file to upload" })

  const fileBuffer = getBuffer(file)
  if (!fileBuffer?.content) return res.status(500).json({ message: "Failed to process file" })

  const cloud = await cloudinary.uploader.upload(fileBuffer.content, { folder: "albums" })

  const result = await sql`
    INSERT INTO albums (title, description, thumbnail)
    VALUES (${req.body.title}, ${req.body.description}, ${cloud.secure_url})
    RETURNING *
  `

  if (redisClient.isReady) await redisClient.del("albums")

  res.json({ message: "Album Created", album: result[0] })
})

/* ===================== ADD SONG ===================== */
export const addSong = TryCatch(async (req: AuthenticatedRequest, res) => {
  if (req.user?.role !== "admin") return res.status(401).json({ message: "You are not an admin" })

  const isAlbum = await sql`SELECT * FROM albums WHERE id = ${req.body.album}`
  if (isAlbum.length === 0) return res.status(404).json({ message: "No album with this id" })

  const file = req.file
  if (!file) return res.status(400).json({ message: "No file to upload" })

  const fileBuffer = getBuffer(file)
  if (!fileBuffer?.content) return res.status(500).json({ message: "Failed to process file" })

  const cloud = await cloudinary.uploader.upload(fileBuffer.content, {
    folder: "songs",
    resource_type: "video"
  })

  await sql`
    INSERT INTO songs (title, description, audio, album_id)
    VALUES (${req.body.title}, ${req.body.description}, ${cloud.secure_url}, ${req.body.album})
  `

  if (redisClient.isReady) {
    await redisClient.del("songs")
    await redisClient.del(`album_songs_${req.body.album}`)
  }

  res.json({ message: "Song Added" })
})

/* ===================== ADD THUMBNAIL ===================== */
export const addThumbnail = TryCatch(async (req: AuthenticatedRequest, res) => {
  if (req.user?.role !== "admin") return res.status(401).json({ message: "You are not an admin" })

  const song = await sql`SELECT * FROM songs WHERE id = ${req.params.id}`
  if (song.length === 0) return res.status(404).json({ message: "No song with this id" })

  const existingSong = song[0]!  // ✅ FIX

  const file = req.file
  if (!file) return res.status(400).json({ message: "No file to upload" })

  const fileBuffer = getBuffer(file)
  if (!fileBuffer?.content) return res.status(500).json({ message: "Failed to process file" })

  const cloud = await cloudinary.uploader.upload(fileBuffer.content)

  const result = await sql`
    UPDATE songs
    SET thumbnail = ${cloud.secure_url}
    WHERE id = ${req.params.id}
    RETURNING *
  `

  if (redisClient.isReady) {
    await redisClient.del("songs")
    await redisClient.del(`album_songs_${existingSong.album_id}`)
  }

  res.json({ message: "Thumbnail added", song: result[0] })
})

/* ===================== DELETE SONG ===================== */
export const deleteSong = TryCatch(async (req: AuthenticatedRequest, res) => {
  if (req.user?.role !== "admin") return res.status(401).json({ message: "You are not an admin" })

  const result = await sql`
    DELETE FROM songs
    WHERE id = ${req.params.id}
    RETURNING *
  `

  if (result.length === 0) return res.status(404).json({ message: "No song with this id" })

  const deletedSong = result[0]!  // ✅ FIX

  if (redisClient.isReady) {
    await redisClient.del("songs")
    await redisClient.del(`album_songs_${deletedSong.album_id}`)
  }

  res.json({ message: "Song deleted successfully" })
})

/* ===================== DELETE ALBUM ===================== */
export const deleteAlbum = TryCatch(async (req: AuthenticatedRequest, res) => {
  if (req.user?.role !== "admin") return res.status(401).json({ message: "You are not an admin" })

  const album = await sql`SELECT * FROM albums WHERE id = ${req.params.id}`
  if (album.length === 0) return res.status(404).json({ message: "No album with this id" })

  await sql`DELETE FROM songs WHERE album_id = ${req.params.id}`
  await sql`DELETE FROM albums WHERE id = ${req.params.id}`

  if (redisClient.isReady) {
    await redisClient.del("albums")
    await redisClient.del("songs")
    await redisClient.del(`album_songs_${req.params.id}`)
  }

  res.json({ message: "Album deleted successfully" })
})
