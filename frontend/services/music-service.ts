import { DeezerMusic, MusicTag } from "@/types/capture";
import axios from "axios";
import { musicSearchSchema } from '@/lib/validations/music';

function mapTracks(results: DeezerMusic[]): MusicTag[] {
    return results.map(item => ({
        ...item,
        artist: item.artist.name,
        cover: item.album.cover_big,
    }));
}

function tracksFromResponse(data: { data?: DeezerMusic[]; error?: { message?: string } }): MusicTag[] {
    if (!Array.isArray(data.data)) throw new Error(data.error?.message || 'Could not load music');
    return mapTracks(data.data);
}

export class MusicService {
    static async getMusic(query: string): Promise<MusicTag[]> {
        const validatedQuery = musicSearchSchema.parse(query);
        const response = await axios.get("https://api.deezer.com/search/track", {
            params: { q: validatedQuery }
        })
        return tracksFromResponse(response.data);
    }

    static async getPopularTracks(): Promise<MusicTag[]> {
        const response = await axios.get('https://api.deezer.com/chart/0/tracks');
        return tracksFromResponse(response.data);
    }
}
