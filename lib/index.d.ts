import { Context, Schema } from 'koishi';
export declare const name = "watermark-remover";
export declare const inject: string[];
export interface Config {
    model: 'Standard V1' | 'Auto V2' | 'Auto V2.3' | 'Manual';
    removeText: boolean;
    removeLogo: boolean;
    enhanceQuality: boolean;
    debug: boolean;
    timeout: number;
}
export declare const Config: Schema<Config>;
export declare function apply(ctx: Context, config: Config): void;
