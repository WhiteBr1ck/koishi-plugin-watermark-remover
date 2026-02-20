import { Context, Schema, h } from 'koishi'
import { resolve, join } from 'path'
import { promises as fs } from 'fs'
import {} from 'koishi-plugin-puppeteer'

export const name = 'watermark-remover'

export const inject = ['puppeteer']

export interface Config {
  model: 'Standard V1' | 'Auto V2' | 'Auto V2.3' | 'Manual'
  removeText: boolean
  removeLogo: boolean
  enhanceQuality: boolean
  debug: boolean
  timeout: number
}

export const Config: Schema<Config> = Schema.object({
  model: Schema.union(['Standard V1', 'Auto V2', 'Auto V2.3', 'Manual'])
    .default('Auto V2.3')
    .description('选择使用的模型。'),
  removeText: Schema.boolean().default(false).description('移除图片中的文字。'),
  removeLogo: Schema.boolean().default(false).description('移除图片中的 Logo。'),
  enhanceQuality: Schema.boolean().default(false).description('增强图片画质。'),
  debug: Schema.boolean().default(false).description('开启调试模式（显示浏览器窗口和详细日志）。'),
  timeout: Schema.number().default(180000).description('处理超时时间（毫秒）。'),
})

export function apply(ctx: Context, config: Config) {
  const logger = ctx.logger('watermark-remover')

  ctx.command('wmremove [image:image]', '去除图片水印')
    .alias('去水印')
    .action(async ({ session }, image) => {
      let imgUrl = image?.src
      if (!imgUrl) {
        const imgElement = h.select(session.elements, 'img')[0]
        imgUrl = imgElement?.attrs.src
      }

      if (!imgUrl) {
        await session.send('请发送一张图片。')
        const input = await session.prompt(30000)
        if (!input) return '输入超时。'
        const img = h.select(input, 'img')[0]
        if (!img) return '未检测到图片。'
        imgUrl = img.attrs.src
      }

      // 发送处理中提示
      const processingMsg = await session.send('正在处理图片，请稍候...')
      const processingMsgId = processingMsg[0]

      // @ts-ignore
      const page = await ctx.puppeteer.page({
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      })

      const root = ctx.baseDir || process.cwd()
      const tempDir = resolve(root, 'data', 'watermark-remover')
      await fs.mkdir(tempDir, { recursive: true })
      const tempFile = resolve(tempDir, `unwatermark_${Date.now()}.png`)

      try {
        if (config.debug) logger.info('正在下载图片...')
        const buffer = await ctx.http.get(imgUrl, { responseType: 'arraybuffer' })
        await fs.writeFile(tempFile, Buffer.from(buffer))
        if (config.debug) logger.info(`图片已保存至临时文件: ${tempFile}`)

        if (config.debug) logger.info('正在打开目标网站...')
        await page.goto('https://unwatermark.ai/', { waitUntil: 'networkidle2' })

        // 选择模型
        if (config.model !== 'Auto V2.3') {
          const modelSelector = `::-p-text(${config.model})`
          try {
            if (config.debug) logger.info(`正在选择模型: ${config.model}`)
            await page.waitForSelector(modelSelector, { timeout: 5000 })
            await page.click(modelSelector)
          } catch (e) {
            logger.warn(`无法选择模型 ${config.model}`)
          }
        }

        // 切换开关
        const toggle = async (text: string, enable: boolean) => {
          if (!enable) return
          const selector = `::-p-text(${text})`
          try {
            if (config.debug) logger.info(`正在开启选项: ${text}`)
            await page.waitForSelector(selector, { timeout: 2000 })
            await page.click(selector)
          } catch (e) {
            logger.warn(`无法开启选项 ${text}`)
          }
        }

        await toggle('Remove Text', config.removeText)
        await toggle('Remove Logo', config.removeLogo)
        await toggle('Enhance Quality', config.enhanceQuality)

        // 上传文件
        if (config.debug) logger.info('正在查找上传入口...')
        // 确保 input[type="file"] 存在
        const fileInput = await page.waitForSelector('input[type="file"]', { timeout: 10000 })
        if (config.debug) logger.info('找到上传入口，开始上传...')
        await fileInput.uploadFile(tempFile)

        // 等待处理完成
        // 观察逻辑：上传后，通常会出现进度条或 "Processing" 字样，完成后会出现 "Download" 按钮
        // 这里我们主要等待 "Download" 按钮出现
        if (config.debug) logger.info('等待处理结果（Download 按钮出现）...')
        
        // 等待 Download 按钮出现，这标志着处理完成
        const downloadButtonSelector = '::-p-text(Download)'
        await page.waitForSelector(downloadButtonSelector, { timeout: config.timeout, visible: true })

        let resultData: string | null = null
        let resultBuffer: Buffer | null = null
        let resultMimeType = 'image/jpeg'
        let resultSource = 'unknown'

        // 优先通过 Download 按钮拿真实输出图
        try {
          if (config.debug) logger.info('处理完成，尝试通过 Download 按钮获取结果图...')

          const responsePromise = page.waitForResponse((response) => {
            const url = response.url()
            const contentType = response.headers()['content-type'] || ''
            const isOutput = url.includes('/output/')
            const isImageType = contentType.includes('image/')
            const isImageExt = /\.(png|jpe?g|webp|bmp|gif)(\?|$)/i.test(url)
            return isOutput && (isImageType || isImageExt)
          }, { timeout: Math.min(config.timeout, 15000) })

          await page.click(downloadButtonSelector)
          const response = await responsePromise
          const downloadUrl = response.url()
          resultMimeType = (response.headers()['content-type'] || 'image/jpeg').split(';')[0]

          const downloadBuffer = await ctx.http.get(downloadUrl, { responseType: 'arraybuffer' })
          resultBuffer = Buffer.from(downloadBuffer)
          resultSource = 'download-response'

          if (config.debug) logger.info(`通过 Download 响应获取结果图片: ${downloadUrl}`)
        } catch (e) {
          if (config.debug) logger.warn('通过 Download 按钮获取结果失败，回退到页面结果图解析。')
        }

        // Download 响应获取失败时，回退到页面中的结果图
        if (!resultBuffer) {
          if (config.debug) logger.info('开始解析页面结果图片...')

          await page.waitForFunction(() => {
            const imgs = Array.from(document.querySelectorAll('img.comparison-image')) as HTMLImageElement[]
            return imgs.some((img) => {
              const src = img.src || ''
              if (src.includes('watermark_remove_before')) return false
              return src.includes('watermark_remove_after') || src.includes('/output/') || src.startsWith('blob:') || src.startsWith('data:image/')
            })
          }, { timeout: config.timeout })

          resultData = await page.evaluate(async () => {
            const images = Array.from(document.querySelectorAll('img.comparison-image')) as HTMLImageElement[]

            const getScore = (src: string) => {
              if (!src || src.includes('watermark_remove_before')) return -1
              if (src.includes('watermark_remove_after')) return 4
              if (src.includes('/output/')) return 3
              if (src.startsWith('blob:')) return 2
              if (src.startsWith('data:image/')) return 2
              if (src.startsWith('http://') || src.startsWith('https://')) return 1
              return 0
            }

            const candidate = images
              .map((img) => img.src)
              .sort((a, b) => getScore(b) - getScore(a))[0]

            if (!candidate || getScore(candidate) < 0) return null

            if (candidate.startsWith('blob:')) {
              const response = await fetch(candidate)
              const blob = await response.blob()
              return new Promise<string | ArrayBuffer | null>((resolve, reject) => {
                const reader = new FileReader()
                reader.onloadend = () => resolve(reader.result)
                reader.onerror = reject
                reader.readAsDataURL(blob)
              })
            }

            return candidate
          }) as string | null

          if (!resultData) {
            throw new Error('未找到处理后的图片结果')
          }

          resultSource = typeof resultData === 'string' && resultData.startsWith('data:')
            ? 'dom-blob-fallback'
            : 'dom-after'
        }

        if (config.debug) {
          const resultDisplay = resultBuffer
            ? `[Buffer ${resultMimeType}]`
            : (typeof resultData === 'string' && resultData.startsWith('data:') ? 'Base64 Data' : resultData)
          logger.info(`找到结果图片地址/数据(${resultSource}): ${resultDisplay}`)
        }

        // 撤回“正在处理”的消息
        try {
          if (session.bot.deleteMessage) {
            await session.bot.deleteMessage(session.channelId, processingMsgId)
          }
        } catch (e) {
          logger.warn('撤回消息失败', e)
        }

        if (resultBuffer) {
          return h.image(resultBuffer, resultMimeType)
        }

        // 如果是 base64 数据，需要转换为 Buffer
        if (typeof resultData === 'string' && resultData.startsWith('data:')) {
            const base64Data = resultData.split(',')[1]
            const buffer = Buffer.from(base64Data, 'base64')
            // 尝试从 data URL 中提取 mime type
            const mimeType = resultData.match(/data:([^;]+);/)?.[1] || 'image/png'
            return h.image(buffer, mimeType)
        }

        return h.image(resultData as string)

      } catch (e) {
        logger.error('处理失败:', e)
        return `处理失败: ${e.message || '未知错误'}`
      } finally {
        await page.close()
        // 总是清理临时文件
        await fs.unlink(tempFile).catch(() => {})
      }
    })
}
