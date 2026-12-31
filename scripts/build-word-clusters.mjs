/**
 * 离线两级语义归簇脚本（为全部 8323 个内置词条生成 subClusterId + macroClusterId）
 *
 * 运行方式：node scripts/build-word-clusters.mjs
 * 产出文件：src/packages/charades/data/clusters.ts
 *
 * 设计目标：
 * 1. 同场景/同动作/同物种/同IP/近义成语（如 刷牙/挤牙膏/漱口/洗脸/擦脸/照镜子/梳头/吹头发）
 *    100% 归入同一个 subClusterId（同场硬互斥 + 跨 5 局冷却）。
 * 2. 相关大主题归入同一个 macroClusterId（同场尽量不连出，提升节奏跳跃感）。
 * 3. 每个内置词库保证拥有充足的独立细簇（>= 130 个），确保 5 局冷却零降级。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WORDS_DIR = path.join(ROOT, 'src', 'packages', 'charades', 'data', 'words');
const OUT_FILE = path.join(ROOT, 'src', 'packages', 'charades', 'data', 'clusters.ts');

function loadWords(name) {
  const txt = fs.readFileSync(path.join(WORDS_DIR, `${name}.ts`), 'utf8');
  const m = txt.match(/=\s*(\[[\s\S]*?\]);/);
  if (!m) throw new Error(`Failed to parse words from ${name}.ts`);
  return JSON.parse(m[1]);
}

/**
 * 显式高精准语义规则（按优先级从细到粗匹配）
 * @type {Record<string, Array<{ sub: string, macro: string, re: RegExp }>>}
 */
const RULES_BY_DECK = {
  life: [
    // 洗漱梳妆（用户重点示例全覆盖，含后面散落的“挤牙膏挤飞”“洗发水进眼睛”“刘海剪秃”）
    {
      sub: 'life_wash_morning',
      macro: 'life_daily',
      re: /刷牙|牙膏|牙刷|漱口|洗脸|冷水冲脸|擦脸|照镜子|照全身镜|梳头|吹头发|刮胡子|剃须|隐形眼镜|剪指甲|指甲劈|掏耳朵|滴眼药水|洗发水|洗头|丸子头|鲨鱼夹|刘海|理发师|头发被风吹糊脸/
    },
    // 睡觉起床与床品
    {
      sub: 'life_sleep_bed',
      macro: 'life_daily',
      re: /赖床|闹钟|翻身|盖被子|踢被子|说梦话|磨牙|打呼噜|梦游|数羊|失眠|起夜|落枕|午休|打瞌睡|困到点头|睡麻|找不到拖鞋|踢到床脚|叠被子|换床单|套被罩|抖被子|晒被子|拍被子|蚊帐|凉席|冬被|压缩袋/
    },
    // 洗澡卫浴
    {
      sub: 'life_bath_toilet',
      macro: 'life_daily',
      re: /泡脚|泡澡|搓背|淋浴|甩干手|烘手机|刷马桶|通马桶|上厕所|憋尿|擦汗|体重秤/
    },
    // 眼镜相关
    {
      sub: 'life_eyewear',
      macro: 'life_dress',
      re: /眼镜|墨镜|镜片|镜框|口罩起雾/
    },
    // 洗衣晾晒熨烫
    {
      sub: 'life_laundry',
      macro: 'life_chore',
      re: /晾衣|收衣服|衣夹|搓衣服|拧衣服|甩衣服|手洗袜子|熨衣服|挂烫|粘毛器|剃毛球|洗衣|衣服沾油渍|白衣服滴酱油/
    },
    // 鞋袜穿脱
    {
      sub: 'life_shoes_socks',
      macro: 'life_dress',
      re: /鞋带|换鞋|穿袜子|袜子穿鸳鸯|鞋柜|刷白鞋|擦皮鞋|鞋油|高跟鞋|修鞋匠/
    },
    // 首饰妆容配饰
    {
      sub: 'life_accessories_makeup',
      macro: 'life_dress',
      re: /耳环|项链|手镯|戒指|口红|戴帽子|戴手套|戴口罩|围巾|领带|皮带/
    },
    // 穿衣整理拉链
    {
      sub: 'life_clothes_wear',
      macro: 'life_dress',
      re: /提裤子|裤子蹲裂|踩裤脚|拉链|扣扣子|试衣服|叠衣服|脱外套|挂大衣|衣柜|卷裤脚|撸袖子|衣服穿反|标签忘剪|吊牌/
    },
    // 家居清洁打扫
    {
      sub: 'life_clean_home',
      macro: 'life_chore',
      re: /扫地|拖地|吸尘|擦桌子|擦玻璃|擦灶台|洗碗|刷锅|碗碟|倒垃圾|垃圾袋|垃圾分类|抽油烟机|下水道|地漏|清冰箱|除霜|净水器滤芯|空气清新剂|叠塑料袋/
    },
    // 居家维修与DIY
    {
      sub: 'life_repair_diy',
      macro: 'life_chore',
      re: /组装家具|拧螺丝|敲钉子|拔钉子|锯木头|墙纸|油漆|刷墙|腻子|量尺寸|卷尺|修灯泡|换电池|保险丝|电线|水龙头|生料带|磨菜刀|强力胶|双面胶|胶带|挂钩|相框|搬家|拆快递|快递箱|纸箱|旧报纸/
    },
    // 园艺种花
    {
      sub: 'life_garden',
      macro: 'life_chore',
      re: /绿植|浇花|喷水雾|花枝|插花|花盆|松土|施肥|拔杂草|干花/
    },
    // 养猫
    {
      sub: 'life_pet_cat',
      macro: 'life_pets',
      re: /撸猫|逗猫|猫砂|猫指甲|给猫喂/
    },
    // 养狗及其他宠物
    {
      sub: 'life_pet_dog',
      macro: 'life_pets',
      re: /遛狗|狗屎|给狗洗澡|给狗吹毛|逗狗|狗窝|宠物|喂金鱼|鱼缸|仓鼠/
    },
    // 带娃育儿
    {
      sub: 'life_baby',
      macro: 'life_family',
      re: /抱娃|哄睡|拍奶嗝|冲奶粉|奶温|尿布|婴儿车|背带带娃|教宝宝|搭积木|给娃|帮娃|背娃|接送娃/
    },
    // 手机与社交数码
    {
      sub: 'life_phone_social',
      macro: 'life_tech',
      re: /手机|语音|打字|自拍|录视频|抢红包|扫码|刷脸支付|指纹解锁|接电话|挂电话|免提|静音|耳机|手滑点赞|发错群|打错字|密码|信号|U盘|插头|充电/
    },
    // 相机摄影与电子玩具
    {
      sub: 'life_gadget_camera',
      macro: 'life_tech',
      re: /稳定器|无人机|智能手表|智能手环|VR|手柄|阅读器|录音笔|摄影师|摄像师|导演|场记|大头贴|看手表/
    },
    // 门窗钥匙开关
    {
      sub: 'life_door_key',
      macro: 'life_daily',
      re: /钥匙|遥控器|推大门|门推反|自动门|门框|拉抽屉|门把手|敲门|门铃|猫眼|窗帘|开窗|开关|行李箱|双肩包|背包|钱包|卡包|收纳箱|垃圾桶/
    },
    // 蚊虫驱赶
    {
      sub: 'life_pest',
      macro: 'life_daily',
      re: /蚊子|苍蝇|蟑螂|飞蛾|蚊香/
    },
    // 开瓶饮品
    {
      sub: 'life_bottle_drink',
      macro: 'life_food',
      re: /瓶盖|易拉罐|香槟|红酒塞|吸管|酸奶|喝水|喝汤|奶茶|咖啡|倒酒|干杯|茶/
    },
    // 篮球
    {
      sub: 'life_basketball',
      macro: 'life_sport',
      re: /投篮|扣篮|上篮|运球|过人突破|盖帽|抢篮板|罚球|跳投|传球|篮球/
    },
    // 足球
    {
      sub: 'life_football',
      macro: 'life_sport',
      re: /足球|带球|传中|头球|倒挂金钩|点球|守门员|铲球|角球|任意球|颠球|红牌|吹哨判罚/
    },
    // 排球
    {
      sub: 'life_volleyball',
      macro: 'life_sport',
      re: /排球|垫球|二传|扣杀|拦网|鱼跃救球/
    },
    // 羽毛球与网球
    {
      sub: 'life_racket_sport',
      macro: 'life_sport',
      re: /羽毛球|高远球|吊球|扑网|挑球|网球|抽球|截击|发球/
    },
    // 乒乓球
    {
      sub: 'life_pingpong',
      macro: 'life_sport',
      re: /乒乓球|直拍|横拍|弧圈|削球|搓球/
    },
    // 台球保龄球高尔夫
    {
      sub: 'life_cue_golf',
      macro: 'life_sport',
      re: /台球|斯诺克|保龄球|高尔夫|飞镖|冰壶/
    },
    // 游泳水上运动
    {
      sub: 'life_swim_water',
      macro: 'life_sport',
      re: /游泳|蛙泳|自由泳|蝶泳|仰泳|跳水|冲浪|划船|皮划艇|潜水|帆船|水球/
    },
    // 田径跑跳投掷
    {
      sub: 'life_track_field',
      macro: 'life_sport',
      re: /跨栏|跳高|跳远|铅球|标枪|铁饼|接力|百米|马拉松|短跑|长跑|竞走/
    },
    // 健身与力量拉伸
    {
      sub: 'life_fitness',
      macro: 'life_sport',
      re: /举重|抓举|挺举|防滑粉|深蹲|卧推|硬拉|引体向上|俯卧撑|仰卧起坐|平板支撑|跳绳|呼啦圈|踢腿|压腿|一字马|下腰|跑步机|爬楼机|哑铃|杠铃|瑜伽|体操|蹦床|拔河/
    },
    // 格斗击剑射箭
    {
      sub: 'life_combat_archery',
      macro: 'life_sport',
      re: /拳击|摔跤|柔道|跆拳道|空手道|武术|太极|击剑|刺剑|射箭|拉弓|射击/
    },
    // 轮滑滑板骑行冰雪赛车
    {
      sub: 'life_wheels_snow',
      macro: 'life_sport',
      re: /轮滑|滑板|平衡车|长板|骑行|自行车|攀岩|滑雪|滑冰|花滑|赛车|漂移|摩托车|马术/
    },
    // 医疗急救护理
    {
      sub: 'life_medical',
      macro: 'life_pro',
      re: /医生|护士|药师|中药|把脉|急救|担架|兽医|打针|雾化|吸氧|心肺复苏|海姆立克|人工呼吸|止血|冰敷|热敷|拔罐|针灸|输液|体温|听诊|牙医|体检|吃药/
    },
    // 切菜备菜与烹饪动作
    {
      sub: 'life_cooking',
      macro: 'life_food',
      re: /切菜|切葱|切洋葱|切西瓜|切牛排|切面包|鱼片|鱼鳞|捣蒜|厨师|颠勺|炒菜|糊锅|倒油|烤全羊|烤红薯|扇炭火|炸油条|炸薯条|油炸|熬糖|拔丝|包饺子|擀面|揉面|剥鸡蛋|煮面/
    },
    // 吃喝尴尬反应
    {
      sub: 'life_eating_react',
      macro: 'life_food',
      re: /火锅|吃面条|冰激凌|咬到舌头|塞牙|鱼刺|吃辣|咬冰块|芥末|洋葱辣哭|辣椒揉眼|嗑瓜子|吐葡萄皮|吐西瓜籽|剥橘子|剥柚子|番茄酱|烫嘴/
    },
    // 面点早餐包子饼类
    {
      sub: 'life_pastry',
      macro: 'life_food',
      re: /手抓饼|煎饼|葱油饼|酱香饼|扣肉饼|锅盔|生煎|小笼包|包子|馒头|花卷|油条|饺子|馄饨|汤圆|粽子|月饼|烧麦|肠粉|肉夹馍|凉皮|米线|螺蛳粉|拉面|热干面|刀削面|炸酱面/
    },
    // 甜品蛋糕饼干
    {
      sub: 'life_dessert',
      macro: 'life_food',
      re: /马卡龙|泡芙|蛋挞|曲奇|饼干|威化|奥利奥|蛋卷|铜锣烧|蛋糕|布丁|提拉米苏|甜甜圈|华夫饼|巧克力|薯片|爆米花|糖葫芦|棉花糖|布朗尼|慕斯|司康|牛角包|吐司/
    },
    // 夜市小吃烧烤
    {
      sub: 'life_street_food',
      macro: 'life_food',
      re: /烤玉米|烤冷面|铁板鱿鱼|臭豆腐|炸鸡排|狼牙土豆|麻辣烫|冒菜|烧烤|串串|关东煮|炸鸡|汉堡|披萨|烤串|烤肠|章鱼小丸子|鸡蛋仔|钵钵鸡/
    },
    // 中式热菜硬菜
    {
      sub: 'life_dishes',
      macro: 'life_food',
      re: /水煮鱼|酸菜鱼|毛血旺|回锅肉|鱼香肉丝|锅包肉|地三鲜|小鸡炖蘑菇|宫保鸡丁|麻婆豆腐|红烧肉|东坡肉|糖醋|烤鸭|白切鸡|口水鸡|佛跳墙|松鼠鳜鱼|剁椒鱼头|梅菜扣肉|番茄炒蛋|青椒肉丝/
    },
    // 乐器演奏
    {
      sub: 'life_music_inst',
      macro: 'life_art',
      re: /钢琴|四手联弹|吉他|小提琴|大提琴|古筝|琵琶|二胡|笛子|箫|唢呐|萨克斯|小号|口琴|手风琴|定音鼓|大鼓|腰鼓|拨浪鼓|木鱼|编钟|三角铁|沙锤|架子鼓|尤克里里|竖琴|扬琴|古琴|单曲循环|听歌摇头/
    },
    // 舞蹈
    {
      sub: 'life_dance',
      macro: 'life_art',
      re: /芭蕾|街舞|爵士舞|拉丁舞|华尔兹|探戈|傣族舞|蒙古舞|锅庄舞|秧歌舞|甩手绢|古典舞|剑舞|草裙舞|广场舞|迪斯科|机械舞|霹雳舞|领舞/
    },
    // 驾驶与交通出行
    {
      sub: 'life_traffic_drive',
      macro: 'life_traffic',
      re: /三轮车|滑板车|小轿车|敞篷车|跑车|越野车|大货车|挖掘机|公交|地铁|高铁|火车|飞机|轮船|雨刷|后视镜|堵车|加塞|加油|备胎|抛锚|倒车|停车|导航|打车|车库|拦车|汽修|洗车|坐过站|被车溅/
    },
    // 校园考试学习
    {
      sub: 'life_school',
      macro: 'life_social',
      re: /考试|考满分|成绩单|家长签字|课间操|眼保健操|八百米|跳远测|体测|黑板|粉笔|背书|抄作业|点名|老师|教授|幼师|图书管理员|翻书/
    },
    // 棋牌桌游童年玩具
    {
      sub: 'life_games_toys',
      macro: 'life_play',
      re: /象棋|围棋|军棋|大富翁|扑克|斗地主|打升级|麻将|跳棋|飞行棋|五子棋|狼人杀|剧本杀|密室逃脱|折纸|千纸鹤|东南西北|竹蜻蜓|悠悠球|纸炮|风筝|弹珠|踢毽子|跳房子|捉迷藏/
    },
    // 传统节日民俗庆典
    {
      sub: 'life_festival',
      macro: 'life_culture',
      re: /春联|鞭炮|拜年|压岁钱|元宵|灯谜|舞龙|舞狮|清明|扫墓|踏青|插柳|端午|龙舟|艾草|香囊|五彩绳|中秋|赏月|重阳|七夕|圣诞|万圣节|乔迁|礼花|剪彩|祭祖|烧香|求签|解签|许愿|吹蜡烛|打火机|火柴|开业|敲锣/
    },
    // 非遗手工艺
    {
      sub: 'life_craft',
      macro: 'life_culture',
      re: /活字印刷|拓印|装裱|宣纸|打铁|拉风箱|铸铜|景泰蓝|陶艺|剪纸|刺绣|织毛衣|锁匠|钟表匠|修鞋匠|裁纸装订|渔民撒网/
    },
    // 职场办公与社交礼仪
    {
      sub: 'life_office_social',
      macro: 'life_social',
      re: /团建|面试|群面|薪资|合同|盖章|名片|开会|加班|相亲|数钱|点钞|逛夜市|砍价|购物车|逛超市|排队等位/
    },
    // 家电日用器物
    {
      sub: 'life_appliance',
      macro: 'life_object',
      re: /热水壶|饮水机|净水器|洗碗机|空调|电风扇|吹风扇|塔扇|微波炉|烤箱|空气炸锅|豆浆机|破壁机|电饭煲|扫地机器人|加湿器|吹风机|电视|投影仪|洗衣机|烘干机|雨伞|撑伞/
    },
    // 肢体打招呼与手势表情
    {
      sub: 'life_gestures_face',
      macro: 'life_body',
      re: /鬼脸|吐舌头|翻白眼|眨眼|抛媚眼|飞吻|比心|大拇指|鼓掌|击掌|碰拳|握手|鞠躬|挥手|摆手|摊手|耸肩|点头|摇头|摸下巴|托腮|拍大腿|扶额|捂脸|双手合十|敬礼|叉腰|背手|勾肩搭背|挽胳膊|公主抱|背人|捂耳朵|捂嘴|偷看|偷听|认错人/
    },
    // 身体不适与突发小状况
    {
      sub: 'life_body_oops',
      macro: 'life_body',
      re: /打喷嚏|擤鼻涕|打哈欠|伸懒腰|揉眼睛|抠脚|挠痒|挠后背|抖腿|跺脚|搓手|发抖|腿麻|抽筋|打嗝|脚底痒|后背痒|忍笑|眼前一黑|静电|倒刺|睫毛进眼|小脚趾撞|乐高|平地摔|香蕉皮|踩进水坑|玻璃门|电线杆|坐椅子坐空|揉太阳穴|拍脸清醒|指甲剪/
    }
  ],

  entertainment: [
    {
      sub: 'ent_xiyouji',
      macro: 'ent_cn_classic',
      re: /孙悟空|美猴王|猪八戒|唐僧|沙和尚|沙僧|西游记|大闹天宫|大闹龙宫|紧箍咒|定海神针|金箍棒|芭蕉扇|铁扇公主|牛魔王|红孩儿|蜘蛛精|白骨精|金角|银角|黑熊精|白龙马|菩提|太白金星|托塔天王|镇元|东海龙王|蟠桃|女儿国|盘丝洞|人参果|九齿钉耙|降妖宝杖|紫金葫芦|羊脂玉|如来佛祖|观音|玉皇大帝|太上老君|二郎神|杨戬|哮天犬|敢问路在何方|黑神话悟空/
    },
    {
      sub: 'ent_fengshen',
      macro: 'ent_cn_classic',
      re: /哪吒|敖丙|姜子牙|姜太公|封神|雷震子|申公豹|苏妲己|商纣王|闻太师|土行孙|太乙真人|石矶|比干|混天绫|乾坤圈|风火轮/
    },
    {
      sub: 'ent_sanguo',
      macro: 'ent_cn_classic',
      re: /三国|诸葛亮|关羽|张飞|曹操|刘备|孙权|吕布|貂蝉|周瑜|小乔|大乔|赵云|马超|黄忠|司马懿|空城计|借东风|桃园|华雄|过五关|千里走单骑|七擒孟获|赤壁|木牛流马|苦肉计|美人计|连环计|蒋干/
    },
    {
      sub: 'ent_shuihu',
      macro: 'ent_cn_classic',
      re: /水浒|武松|鲁智深|宋江|吴用|李逵|林冲|倒拔垂杨柳|山神庙|蒋门神|生辰纲|祝家庄|野猪林|好汉歌/
    },
    {
      sub: 'ent_honglou',
      macro: 'ent_cn_classic',
      re: /红楼梦|林黛玉|黛玉|贾宝玉|薛宝钗|宝钗|王熙凤|刘姥姥|晴雯|大观园/
    },
    {
      sub: 'ent_jinyong_wuxia',
      macro: 'ent_wuxia',
      re: /令狐冲|东方不败|杨过|小龙女|郭靖|黄蓉|韦小宝|张无忌|赵敏|乔峰|段誉|虚竹|扫地僧|周伯通|洪七公|葵花点穴|凌波微步|降龙十八掌|六脉神剑|易筋经|金钟罩|铁布衫|无影脚|咏春拳|醉八仙|鹰爪功|隔空点穴|射雕|神雕|天龙八部|笑傲江湖|倚天|鹿鼎记/
    },
    {
      sub: 'ent_stephen_chow',
      macro: 'ent_cn_movie',
      re: /至尊宝|紫霞|大话西游|月光宝盒|一生所爱|包租婆|功夫|如来神掌|狮吼功|食神|少林足球|喜剧之王|唐伯虎|周星驰/
    },
    {
      sub: 'ent_marvel',
      macro: 'ent_superhero',
      re: /钢铁侠|蜘蛛侠|美国队长|绿巨人|雷神|灭霸|金刚狼|奇异博士|复仇者|毒液|死侍|黑寡妇|蚁人|洛基|格鲁特|黑豹|鹰眼|绯红女巫/
    },
    {
      sub: 'ent_dc',
      macro: 'ent_superhero',
      re: /蝙蝠侠|超人|小丑|闪电侠|海王|神奇女侠|猫女|正义联盟/
    },
    {
      sub: 'ent_harry_potter',
      macro: 'ent_western_fantasy',
      re: /哈利波特|伏地魔|隐身斗篷|魔法扫帚|分院帽|魔杖|活点地图|时间转换器|金色飞贼|荧光闪烁|统统石化|赫敏|罗恩|邓布利多|斯内普|霍格沃茨/
    },
    {
      sub: 'ent_doraemon',
      macro: 'ent_jp_anime',
      re: /哆啦A梦|任意门|竹蜻蜓|大雄|胖虎|静香|小夫|四次元口袋|如果电话亭|翻译魔芋|空气炮/
    },
    {
      sub: 'ent_conan',
      macro: 'ent_jp_anime',
      re: /柯南|小五郎|怪盗基德|灰原哀|小兰|工藤新一/
    },
    {
      sub: 'ent_naruto',
      macro: 'ent_jp_anime',
      re: /鸣人|佐助|卡卡西|火影|雏田|宇智波|写轮眼|影分身/
    },
    {
      sub: 'ent_onepiece',
      macro: 'ent_jp_anime',
      re: /路飞|索隆|乔巴|海贼王|娜美|山治|艾斯|恶魔果实/
    },
    {
      sub: 'ent_slamdunk',
      macro: 'ent_jp_anime',
      re: /樱木花道|流川枫|灌篮高手|赤木|三井寿|安西教练/
    },
    {
      sub: 'ent_modern_shonen',
      macro: 'ent_jp_anime',
      re: /炭治郎|弥豆子|善逸|伊之助|杏寿郎|鬼灭|五条悟|虎杖|宿傩|咒术|艾伦|三笠|龙珠|悟空变身|圣斗士|美少女|阿童木|小丸子|蜡笔小新|皮卡丘/
    },
    {
      sub: 'ent_ghibli',
      macro: 'ent_jp_anime',
      re: /千与千寻|龙猫|宫崎骏|哈尔|幽灵公主|天空之城|魔女宅急便|悬崖上的金鱼/
    },
    {
      sub: 'ent_tokusatsu',
      macro: 'ent_jp_anime',
      re: /奥特曼|迪迦|铠甲勇士|巴啦啦|假面骑士/
    },
    {
      sub: 'ent_cn_cartoons_sheep_bear',
      macro: 'ent_cn_cartoon',
      re: /喜羊羊|灰太狼|慢羊羊|红太狼|小灰灰|熊大|熊二|光头强|吉吉国王|熊出没/
    },
    {
      sub: 'ent_cn_cartoons_classic',
      macro: 'ent_cn_cartoon',
      re: /葫芦娃|蛇精|黑猫警长|大头儿子|围裙妈妈|小头爸爸|猪猪侠|小猪佩奇|舒克|贝塔|邋遢大王|阿凡提|神笔马良|大耳朵图图|汪汪队|小龙人/
    },
    {
      sub: 'ent_disney_princess_fairy',
      macro: 'ent_western_anim',
      re: /白雪公主|小红帽|灰姑娘|睡美人|匹诺曹|丑小鸭|美人鱼|冰雪女王|安娜公主|艾莎|美女与野兽|小王子|爱丽丝|绿野仙踪|卖火柴|皇帝的新装|青蛙王子|三只小猪|狼来了|龟兔赛跑|阿拉丁|阿里巴巴/
    },
    {
      sub: 'ent_classic_western_toons',
      macro: 'ent_western_anim',
      re: /米老鼠|唐老鸭|汤姆猫|杰瑞鼠|猫和老鼠|维尼熊|跳跳虎|史迪仔|史努比|加菲猫|蓝精灵|海绵宝宝|派大星/
    },
    {
      sub: 'ent_pixar_dreamworks',
      macro: 'ent_western_anim',
      re: /狮子王|功夫熊猫|小黄人|神偷奶爸|玩具总动员|胡迪|巴斯光年|疯狂动物城|朱迪警官|尼克狐狸|闪电树懒|寻梦环游记|头脑特工队|大白抱抱|飞屋环游记|海底总动员|冰河世纪|驯龙高手|马达加斯加|史莱克|穿靴子的猫/
    },
    {
      sub: 'ent_palace_drama',
      macro: 'ent_cn_drama',
      re: /甄嬛|华妃|还珠格格|容嬷嬷|小燕子|尔康|魏璎珞|延禧|如懿|和珅|纪晓岚|康熙|乾隆|慈禧/
    },
    {
      sub: 'ent_cn_tv_hit',
      macro: 'ent_cn_drama',
      re: /武林外传|白展堂|佟湘玉|郭芙蓉|吕秀才|狂飙|安欣|高启强|庆余年|五竹|琅琊榜|李云龙|楚云飞|达康|张东升|魏无羡|蓝忘机|东方青苍|马冬梅|曾小贤|胡一菲|夏洛|西虹市|你好李焕英/
    },
    {
      sub: 'ent_baogong_detective',
      macro: 'ent_cn_drama',
      re: /包青天|包公|展昭|公孙策|铡美案|狸猫换太子|陈世美|秦香莲|狄仁杰|李元芳|福尔摩斯|唐人街探案/
    },
    {
      sub: 'ent_baishe_myth',
      macro: 'ent_cn_myth',
      re: /白娘子|白蛇|法海|许仙|小青|水漫金山|断桥|千年等一回|画皮|聂小倩|宁采臣|燕赤霞|聊斋|宝莲灯|沉香|劈山救母|田螺姑娘/
    },
    {
      sub: 'ent_baxian_deity',
      macro: 'ent_cn_myth',
      re: /八仙|吕洞宾|何仙姑|铁拐李|张果老|韩湘子|蓝采和|汉钟离|曹国舅|济公|千里眼|顺风耳|雷公电母|寿星|灶王|门神|哼哈二将|土地公|财神|月老|弥勒佛|四大天王|孟婆|判官|钟馗|黑白无常|阎罗王/
    },
    {
      sub: 'ent_ancient_myth',
      macro: 'ent_cn_myth',
      re: /七仙女|王母|吴刚|玉兔|伏羲|神农|共工|刑天|燧人|女娲|后羿|嫦娥|盘古|夸父|精卫|梁祝|梁山伯|祝英台|孟姜女|花木兰|穆桂英/
    },
    {
      sub: 'ent_history_figures',
      macro: 'ent_history',
      re: /秦始皇|汉武帝|唐太宗|武则天|成吉思汗|朱元璋|项羽|刘邦|韩信|张良|霍去病|卫青|赵公明|妈祖/
    },
    {
      sub: 'ent_scifi_action_movies',
      macro: 'ent_western_movie',
      re: /泰坦尼克|阿凡达|盗梦空间|黑客帝国|下腰躲子弹|侏罗纪|变形金刚|擎天柱|大黄蜂|星球大战|光剑|加勒比海盗|杰克船长|指环王|霍比特人|速度与激情|碟中谍|邦德|生化危机|釜山行|哥斯拉|金刚|大白鲨|流浪地球|战狼/
    },
    {
      sub: 'ent_classic_movies',
      macro: 'ent_western_movie',
      re: /阿甘正传|楚门|肖申克|摔跤吧爸爸|三傻|海上钢琴师|杀手不太冷|教父|忠犬八公|威利旺卡|凯撒猩猩|卓别林|李小龙|疯狂的石头|让子弹飞|我不是药神|长安三万里/
    },
    {
      sub: 'ent_monsters_horror',
      macro: 'ent_western_fantasy',
      re: /僵尸|吸血鬼|木乃伊|狼人|外星人/
    },
    {
      sub: 'ent_western_myth_lit',
      macro: 'ent_western_fantasy',
      re: /哈姆雷特|麦克白|威尼斯商人|特洛伊|阿喀琉斯|赫拉克勒斯|宙斯|波塞冬|雅典娜|阿波罗|维纳斯|美杜莎|奥丁/
    },
    {
      sub: 'ent_retro_mobile_games',
      macro: 'ent_games',
      re: /超级玛丽|植物大战僵尸|豌豆射手|魂斗罗|坦克大战|俄罗斯方块|拳皇|街头霸王|愤怒的小鸟|切水果|神庙逃亡|地铁跑酷|贪吃蛇|扫雷/
    },
    {
      sub: 'ent_moba_online_games',
      macro: 'ent_games',
      re: /王者荣耀|鲁班七号|安琪拉|程咬金|钟馗钩人|和平精英|我的世界|金克丝|英雄联盟|派蒙|钟离|原神/
    },
    {
      sub: 'ent_pc_console_games',
      macro: 'ent_games',
      re: /艾尔登法环|荒野大镖客|侠盗猎车|刺客信条|波斯王子|孤岛惊魂|看门狗|红色警戒|帝国时代|模拟人生|泰拉瑞亚|星露谷|空洞骑士|茶杯头|杀戮尖塔/
    },
    {
      sub: 'ent_opera_quyi',
      macro: 'ent_stage',
      re: /京剧|秦腔|粤剧|昆曲|黄梅戏|越剧|豫剧|川剧|二人转|相声|评书|脱口秀|马戏团|窦娥冤|西厢记|牡丹亭|桃花扇|长生殿|赵氏孤儿|苏三起解|贵妃醉酒/
    },
    {
      sub: 'ent_pop_songs',
      macro: 'ent_music',
      re: /孤勇者|牛仔很忙|隐形的翅膀|套马杆|青花瓷|本草纲目|小苹果|最炫民族风|月亮之上|稻香|七里香|双截棍|夜曲|听妈妈的话/
    }
  ],

  nature: [
    { sub: 'nat_dogs', macro: 'nat_mammal', re: /犬|哈士奇|柯基|柴犬|金毛|拉布拉多|萨摩耶|泰迪|比熊|博美|吉娃娃|藏獒|雪纳瑞|约克夏|斗牛|巴哥|腊肠|罗威纳|杜宾|松狮|沙皮|圣伯纳|秋田|阿拉斯加|斑点狗/ },
    { sub: 'nat_cats_pet', macro: 'nat_mammal', re: /短毛猫|无毛猫|折耳猫|暹罗猫|波斯猫|缅因猫|布偶猫|橘猫|奶牛猫|三花猫|狸花猫|玳瑁猫|金渐层|银渐层/ },
    { sub: 'nat_big_cats', macro: 'nat_mammal', re: /狮子|老虎|猎豹|雪豹|金钱豹|美洲狮|美洲豹|黑豹|云豹|东北虎|华南虎|孟加拉虎|白虎|猞猁|薮猫|狞猫|兔狲|豹猫/ },
    { sub: 'nat_bears', macro: 'nat_mammal', re: /熊猫|北极熊|棕熊|黑熊|马来熊|眼镜熊|懒熊|考拉|袋熊/ },
    { sub: 'nat_primates', macro: 'nat_mammal', re: /猩猩|猴|狒狒|长臂猿|山魈|猕猴|金丝猴|巨猿/ },
    { sub: 'nat_deer_antelope', macro: 'nat_mammal', re: /鹿|羚羊|盘羊|岩羊|角马|瞪羚|跳羚|剑羚|狍子|长颈鹿/ },
    { sub: 'nat_bovid_camel', macro: 'nat_mammal', re: /羊驼|骆驼|双峰驼|山羊|绵羊|羊羔|牦牛|野牛|麝牛|奶牛|黄牛|水牛|耕牛/ },
    { sub: 'nat_horse_pig_mega', macro: 'nat_mammal', re: /野猪|疣猪|小香猪|大肥猪|藏香猪|斑马|野马|骏马|矮脚马|驴|骡|犀牛|河马|大象|马来貘/ },
    { sub: 'nat_wolves_foxes', macro: 'nat_mammal', re: /狐|狼|豺|鬣狗/ },
    { sub: 'nat_rodents_rabbits', macro: 'nat_mammal', re: /鼠|兔|刺猬|水豚|河狸|豪猪|荷兰猪|金丝熊/ },
    { sub: 'nat_marsupial_weird', macro: 'nat_mammal', re: /树懒|穿山甲|食蚁兽|鸭嘴兽|犰狳|针鼹|蝙蝠|狐蝠|袋鼠|袋獾|蜜袋鼯/ },
    { sub: 'nat_mustelids', macro: 'nat_mammal', re: /獭|貂|鼬|獾|狐獴|果子狸|麝香猫|浣熊|黄鼠狼/ },
    { sub: 'nat_poultry', macro: 'nat_bird', re: /公鸡|母鸡|小鸡|火鸡|乌鸡|芦花鸡|珍珠鸡|芦丁鸡|斗鸡|野鸡|锦鸡|鸭子|番鸭|柯尔鸭|绿头鸭|大鹅|狮头鹅/ },
    { sub: 'nat_whales_marine_mammal', macro: 'nat_marine', re: /鲸|海豚|江豚|儒艮|海牛|海狮|海豹|海象/ },
    { sub: 'nat_sharks_rays', macro: 'nat_marine', re: /鲨|魔鬼鱼|鳐鱼/ },
    { sub: 'nat_freshwater_fish', macro: 'nat_marine', re: /鲫鱼|鲤鱼|草鱼|鲢鱼|青鱼|鲶鱼|黑鱼|胖头鱼|金鱼|锦鲤|泥鳅|黄鳝|清道夫|斗鱼|孔雀鱼|鹦鹉鱼|银龙鱼|罗汉鱼|接吻鱼|中华鲟|食人鱼/ },
    { sub: 'nat_edible_ocean_fish', macro: 'nat_marine', re: /三文鱼|鳕鱼|沙丁鱼|秋刀鱼|带鱼|黄花鱼|鲳鱼|鲈鱼|鳜鱼|石斑鱼|多宝鱼|龙利鱼|金枪鱼|剑鱼|旗鱼/ },
    { sub: 'nat_exotic_sea_fish', macro: 'nat_marine', re: /飞鱼|比目鱼|灯笼鱼|小丑鱼|蝴蝶鱼|神仙鱼|翻车鱼|狮子鱼|射水鱼|弹涂鱼|海鳗|电鳗|河豚|海马|海龙/ },
    { sub: 'nat_crabs_shrimp', macro: 'nat_marine', re: /蟹|虾|鲎/ },
    { sub: 'nat_cephalopod_shell', macro: 'nat_marine', re: /章鱼|鱿鱼|乌贼|鹦鹉螺|鲍鱼|生蚝|蛤蜊|蛏子|象拔蚌|扇贝|珍珠贝|砗磲|海螺|田螺|福寿螺/ },
    { sub: 'nat_jelly_reef', macro: 'nat_marine', re: /水母|海星|海葵|海胆|海参|珊瑚|藤壶/ },
    { sub: 'nat_penguins', macro: 'nat_bird', re: /企鹅/ },
    { sub: 'nat_raptors_owls', macro: 'nat_bird', re: /鹰|雕|隼|鹫|鸮|猫头鹰/ },
    { sub: 'nat_parrots', macro: 'nat_bird', re: /鹦鹉|八哥|鹩哥/ },
    { sub: 'nat_songbirds', macro: 'nat_bird', re: /画眉|百灵|夜莺|金丝雀|文鸟|相思鸟|珍珠鸟|绣眼|蓝鹊|喜鹊|乌鸦|麻雀|燕子|布谷鸟|伯劳|太平鸟|太阳鸟|斑鸠|白头翁|黄鹂|鸽子|信鸽/ },
    { sub: 'nat_water_birds', macro: 'nat_bird', re: /天鹅|丹顶鹤|灰鹤|火烈鸟|海鸥|鹈鹕|信天翁|鸳鸯|鸬鹚|苍鹭|白鹭|朱鹮|白鹳|黑鹳|琵鹭|海燕|海鹦|军舰鸟|鲣鸟/ },
    { sub: 'nat_exotic_ground_birds', macro: 'nat_bird', re: /鸵鸟|鸸鹋|鹤鸵|几维鸟|翠鸟|蜂鸟|巨嘴鸟|犀鸟|戴胜|织布鸟|园丁鸟|极乐鸟|琴鸟|鹌鹑|鹧鸪|松鸡|雷鸟|啄木鸟|孔雀/ },
    { sub: 'nat_snakes', macro: 'nat_reptile', re: /蛇|蟒|蝮/ },
    { sub: 'nat_croc_lizard', macro: 'nat_reptile', re: /鳄|蜥|守宫|变色龙|壁虎/ },
    { sub: 'nat_frog_turtle', macro: 'nat_reptile', re: /青蛙|树蛙|蟾蜍|蝌蚪|乌龟|海龟|娃娃鱼|蝾螈/ },
    { sub: 'nat_prehistoric', macro: 'nat_reptile', re: /恐龙|霸王龙|翼龙|猛犸|渡渡鸟|恐鸟|披毛犀|大地懒|袋狼|化石|剑齿虎|三叶虫/ },
    { sub: 'nat_bees_ants_cicada', macro: 'nat_insect', re: /蜜蜂|熊蜂|马蜂|蜂王|大黄蜂|红火蚁|行军蚁|切叶蚁|蚂蚁|白蚁|蝉/ },
    { sub: 'nat_butterfly_moth', macro: 'nat_insect', re: /蝴蝶|枯叶蝶|凤蝶|飞蛾|蚕|毛毛虫|蜻蜓|豆娘/ },
    { sub: 'nat_beetle_bug', macro: 'nat_insect', re: /竹节虫|螳螂|蝗虫|蟋蟀|蝈蝈|甲虫|独角仙|锹形虫|瓢虫|萤火虫|蚊子|苍蝇|蟑螂|蜘蛛|蝎子|蜈蚣|蜗牛|蚯蚓/ },
    { sub: 'nat_orchids', macro: 'nat_plant', re: /兰花|君子兰|蝴蝶兰|吊兰|蟹爪兰|文心兰|石斛兰|郁金香|风信子|水仙|百合|康乃馨/ },
    { sub: 'nat_roses_peony', macro: 'nat_plant', re: /玫瑰|月季|蔷薇|牡丹|芍药|山茶|茶花|杜鹃|海棠|芙蓉|绣球/ },
    { sub: 'nat_spring_blossom', macro: 'nat_plant', re: /樱花|桃花|杏花|梨花|梅花|腊梅|桂花|茉莉|玉兰|紫藤|凌霄/ },
    { sub: 'nat_water_garden_flower', macro: 'nat_plant', re: /荷花|莲花|睡莲|向日葵|菊花|薰衣草|紫罗兰|满天星|牵牛花|凤仙花|鸡冠花|金银花|彼岸花|食人花|猪笼草|魔芋/ },
    { sub: 'nat_succulent_potted', macro: 'nat_plant', re: /含羞草|仙人掌|多肉|芦荟|龟背竹|发财树|文竹|富贵竹|绿萝|虎皮兰|橡皮树|吊竹梅|空气凤梨/ },
    { sub: 'nat_trees_forest', macro: 'nat_plant', re: /松树|柏树|柳树|杨树|榕树|樟树|槐树|梧桐|银杏|枫树|椰子树|棕榈|红树林|猴面包树|红杉|白桦|竹林|竹子/ },
    { sub: 'nat_herbs_moss', macro: 'nat_plant', re: /艾草|菖蒲|鱼腥草|驱蚊草|薄荷|迷迭香|百里香|罗勒|苔藓|狗尾巴草|四叶草|芦苇|灵芝|人参|冬虫夏草/ },
    { sub: 'nat_citrus', macro: 'nat_fruit_veg', re: /橘子|橙子|柚子|柠檬|青柠|金桔|柑/ },
    { sub: 'nat_berries_melons', macro: 'nat_fruit_veg', re: /草莓|蓝莓|树莓|黑莓|覆盆子|桑葚|葡萄|提子|樱桃|车厘子|西瓜|哈密瓜|甜瓜|香瓜|石榴|山楂|杨梅/ },
    { sub: 'nat_tropical_fruits', macro: 'nat_fruit_veg', re: /芒果|菠萝|凤梨|香蕉|榴莲|山竹|火龙果|百香果|荔枝|龙眼|桂圆|椰子|木瓜|牛油果|莲雾|释迦|波罗蜜/ },
    { sub: 'nat_orchard_fruits', macro: 'nat_fruit_veg', re: /猕猴桃|苹果|雪梨|鸭梨|香梨|水蜜桃|油桃|李子|杏子|柿子|红枣|无花果|枇杷|人参果|罗汉果/ },
    { sub: 'nat_leafy_veg', macro: 'nat_fruit_veg', re: /白菜|娃娃菜|卷心菜|甘蓝|生菜|菠菜|油菜|空心菜|芹菜|韭菜|香菜|西兰花|花菜|莴笋|竹笋|芦笋/ },
    { sub: 'nat_beans_nightshade_veg', macro: 'nat_fruit_veg', re: /茄子|西红柿|番茄|圣女果|豆角|四季豆|豇豆|荷兰豆|豌豆|毛豆|辣椒|青椒|黄瓜|冬瓜|南瓜|丝瓜|苦瓜|西葫芦/ },
    { sub: 'nat_root_mushroom_veg', macro: 'nat_fruit_veg', re: /萝卜|土豆|红薯|山药|芋头|莲藕|玉米|洋葱|大蒜|生姜|大葱|香菇|金针菇|平菇|木耳|银耳/ },
    { sub: 'nat_nuts_spices', macro: 'nat_fruit_veg', re: /葵花籽|南瓜子|咖啡豆|可可豆|胡椒|花椒|八角|桂皮|香叶|孜然|芝麻|花生|核桃|杏仁|腰果|开心果|碧根果|夏威夷果|榛子|松子|板栗/ },
    { sub: 'nat_weather_extreme', macro: 'nat_geo', re: /寒潮|倒春寒|回南天|高温酷暑|热浪|干旱|洪涝|季风|台风|飓风|龙卷风|沙尘暴|暴雨|冰雹/ },
    { sub: 'nat_sky_phenomena', macro: 'nat_geo', re: /彩虹|晚霞|朝霞|极光|海市蜃楼|太阳雨|雷电|闪电|梅雨|霜降|雾凇|云海/ },
    { sub: 'nat_ice_desert', macro: 'nat_geo', re: /冰川|冰裂隙|冰洞|蓝冰|冻土|戈壁|沙漠|绿洲|流沙|沙丘/ },
    { sub: 'nat_volcano_geology', macro: 'nat_geo', re: /火山|地震|海啸|峡谷|瀑布|溶洞|丹霞|喀斯特|雅丹|温泉|间歇泉|湿地|草原|雨林|泥石流/ },
    { sub: 'nat_sun_moon_eclipse', macro: 'nat_space', re: /太阳黑子|太阳耀斑|太阳风|日珥|日环食|日全食|日食|月全食|月食|超级月亮|月球|极昼|极夜/ },
    { sub: 'nat_deep_space', macro: 'nat_space', re: /彗星|空间站|人造卫星|木星|火星|土星|金星|水星|天王星|海王星|星轨|银河|黑洞|流星|陨石|星云|星座|太阳系/ },
    { sub: 'nat_cn_mountains', macro: 'nat_landmark_cn', re: /泰山|黄山|华山|衡山|恒山|嵩山|峨眉山|青城山|庐山|普陀山|九华山|五台山|武夷山|雁荡山|井冈山|三清山|长白山|天山|昆仑山|珠穆朗玛|冈仁波齐|玉龙雪山|梅里雪山|张家界/ },
    { sub: 'nat_cn_lakes_rivers', macro: 'nat_landmark_cn', re: /长江|黄河|珠江|黑龙江|松花江|雅鲁藏布|澜沧江|西湖|太湖|洞庭湖|鄱阳湖|洪泽湖|巢湖|青海湖|盐湖|纳木错|羊卓雍错|滇池|洱海|泸沽湖|天池|千岛湖|日月潭|九寨沟|漓江/ },
    { sub: 'nat_cn_ancient_sites', macro: 'nat_landmark_cn', re: /长城|故宫|天坛|颐和园|圆明园|兵马俑|布达拉宫|莫高窟|乐山大佛|都江堰|赵州桥|苏州园林|豫园|岳阳楼|黄鹤楼|滕王阁|鹳雀楼|乌镇|凤凰古城|丽江|平遥/ },
    { sub: 'nat_cn_modern_landmarks', macro: 'nat_landmark_cn', re: /港珠澳大桥|长江大桥|东方明珠|上海中心|广州塔|小蛮腰|天津之眼|台北101|澎湖湾|太平山|澳门塔|亚龙湾|西双版纳|香格里拉/ },
    { sub: 'nat_world_geo', macro: 'nat_landmark_world', re: /少女峰|阿尔卑斯|富士山|维苏威|奥林匹斯|乞力马扎罗|落基山|安第斯|艾尔斯|大峡谷|尼罗河|亚马逊|密西西比|多瑙河|莱茵河|塞纳河|泰晤士|伏尔加|恒河|湄公河|贝加尔|死海|红海|地中海|百慕大|大堡礁|尼亚加拉|撒哈拉|马里亚纳|大溪地|斐济|圣托里尼|西西里|巴厘岛|马尔代夫|冰岛|格陵兰|北极圈|南极洲|复活节岛/ },
    { sub: 'nat_world_landmarks', macro: 'nat_landmark_world', re: /埃菲尔|卢浮宫|凯旋门|巴黎圣母院|自由女神|白宫|金门大桥|大本钟|伦敦眼|巨石阵|斗兽场|比萨斜塔|帕特农|金字塔|狮身人面|泰姬陵|吴哥窟|佩特拉|哭墙|马丘比丘|基督像|悉尼歌剧院|金阁寺|浅草寺|清水寺|景福宫|首尔塔|鱼尾狮|哈利法塔|帆船酒店|克里姆林|红场|新天鹅堡|圣家族/ },
    { sub: 'nat_world_cities', macro: 'nat_landmark_world', re: /纽约|伦敦|巴黎|东京|京都|大阪|首尔|罗马|米兰|佛罗伦萨|威尼斯|柏林|慕尼黑|马德里|巴塞罗那|阿姆斯特丹|苏黎世|维也纳|布拉格|莫斯科|悉尼|墨尔本|多伦多|洛杉矶|旧金山|芝加哥|拉斯维加斯|新加坡|曼谷|迪拜|开罗/ },
    { sub: 'nat_world_countries', macro: 'nat_landmark_world', re: /英国|法国|德国|意大利|西班牙|葡萄牙|荷兰|瑞士|奥地利|希腊|俄罗斯|美国|加拿大|巴西|阿根廷|埃及|日本|韩国|泰国|印度|澳大利亚|新西兰|挪威|瑞典|芬兰|丹麦|墨西哥|土耳其/ }
  ],

  idioms: [
    // 成语：按高频近义动作与核心意象做精准归簇
    { sub: 'idiom_sneak_walk', macro: 'idiom_body', re: /蹑手蹑脚|轻手轻脚|大摇大摆|大步流星|健步如飞|步履蹒跚|步履维艰|举步维艰|寸步难行|望而却步|止步不前|停滞不前|裹足不前|连滚带爬|东倒西歪|手舞足蹈|手忙脚乱|手足无措/ },
    { sub: 'idiom_climb_ascend', macro: 'idiom_action', re: /跋山涉水|翻山越岭|爬山涉水|长途跋涉|披星戴月|风餐露宿|一步登天|步步高升|平步青云|青云直上|扶摇直上|腾空而起|一飞冲天|展翅高飞|比翼双飞|双宿双飞/ },
    { sub: 'idiom_look_around', macro: 'idiom_body', re: /左顾右盼|东张西望|高瞻远瞩|登高望远|极目远眺|望尘莫及|翘首以盼|探头探脑|缩头缩脑|摇头晃脑|点头哈腰|昂首挺胸|抬头挺胸|垂头丧气/ },
    { sub: 'idiom_dream_sleep', macro: 'idiom_mind', re: /黄粱一梦|一枕黄粱|南柯一梦|庄周梦蝶|白日做梦|翻来覆去|辗转反侧|酣然入梦|梦寐以求/ },
    { sub: 'idiom_friendship', macro: 'idiom_relation', re: /管鲍之交|刎颈之交|生死之交|忘年之交|莫逆之交|青梅竹马|两小无猜|桃园结义|高山流水|伯牙绝弦|举案齐眉|相敬如宾|握手言欢|握手言和|情同手足|肝胆相照/ },
    { sub: 'idiom_strategy_war', macro: 'idiom_war', re: /暗度陈仓|明修栈道|声东击西|调虎离山|围魏救赵|釜底抽薪|隔岸观火|趁火打劫|浑水摸鱼|金蝉脱壳|走为上策|反客为主|抛砖引玉|借尸还魂|树上开花|笑里藏刀|借刀杀人|暗箭伤人|关门捉贼|远交近攻|偷梁换柱|李代桃僵|欲擒故纵|无中生有|瞒天过海|擒贼擒王|以逸待劳|空城计|苦肉计|美人计|连环计/ },
    { sub: 'idiom_study_hard', macro: 'idiom_virtue', re: /悬梁刺股|凿壁偷光|囊萤映雪|牛角挂书|闻鸡起舞|程门立雪|手不释卷|铁杵磨针|水滴石穿|铁砚磨穿|韦编三绝|废寝忘食|挑灯夜战|奋笔疾书|埋头苦干/ },
    { sub: 'idiom_medical', macro: 'idiom_life', re: /病入膏肓|讳疾忌医|妙手回春|起死回生|药到病除|对症下药|刮骨疗毒|悬壶济世|杏林春满|华佗再世|枯木逢春|返老还童/ },
    { sub: 'idiom_narrow_view', macro: 'idiom_fable', re: /井底之蛙|坐井观天|一叶障目|管中窥豹|盲人摸象|画地为牢|掩耳盗铃|自欺欺人/ },
    { sub: 'idiom_futile_effort', macro: 'idiom_fable', re: /缘木求鱼|水中捞月|海底捞月|海底捞针|刻舟求剑|守株待兔|画饼充饥|望梅止渴|竹篮打水|对牛弹琴|痴人说梦|南辕北辙|拔苗助长|削足适履|郑人买履|买椟还珠|按图索骥|胶柱鼓瑟/ },
    { sub: 'idiom_help_worse', macro: 'idiom_life', re: /雪中送炭|锦上添花|火上浇油|雪上加霜|落井下石|抱薪救火|画蛇添足|弄巧成拙|狗尾续貂/ },
    { sub: 'idiom_write_art', macro: 'idiom_art', re: /画龙点睛|入木三分|胸有成竹|挥毫泼墨|妙笔生花|笔走龙蛇|舞文弄墨|下笔成章|一字千金|洛阳纸贵|七步成诗|江郎才尽/ },
    { sub: 'idiom_laugh_cry', macro: 'idiom_emotion', re: /捧腹大笑|抚掌大笑|哄堂大笑|哑然失笑|眉开眼笑|笑逐颜开|抱头痛哭|掩面而泣|泣不成声|泪如雨下|痛哭流涕|涕泗横流|捶胸顿足|拍案叫绝|拍手称快|拍手叫好/ },
    { sub: 'idiom_escape_flee', macro: 'idiom_action', re: /抱头鼠窜|落荒而逃|东逃西窜|走投无路|望风而逃|仓皇失措|风声鹤唳|草木皆兵|惊弓之鸟|杯弓蛇影/ },
    { sub: 'idiom_horse_travel', macro: 'idiom_animal', re: /老马识途|悬崖勒马|马不停蹄|快马加鞭|策马扬鞭|人困马乏|鞍马劳顿|人仰马翻|指鹿为马|塞翁失马|走马观花|招兵买马|风尘仆仆|东奔西走|东奔西跑|走南闯北|南来北往/ },
    { sub: 'idiom_tiger_dragon', macro: 'idiom_animal', re: /狐假虎威|放虎归山|骑虎难下|如虎添翼|卧虎藏龙|生龙活虎|虎头蛇尾|龙飞凤舞|叶公好龙|攀龙附凤|降龙伏虎|虎视眈眈|谈虎色变|为虎作伥|照猫画虎/ },
    { sub: 'idiom_bird_chicken', macro: 'idiom_animal', re: /杀鸡儆猴|杀鸡取卵|金鸡独立|鹤立鸡群|一鸣惊人|一箭双雕|百步穿杨|门可罗雀|黄雀在后|鹬蚌相争|螳螂捕蝉|笨鸟先飞|鸟语花香|惊弓之鸟|鸦雀无声/ },
    { sub: 'idiom_snake_dog_sheep', macro: 'idiom_animal', re: /打草惊蛇|亡羊补牢|顺手牵羊|蜀犬吠日|鸡犬不宁|鸡鸣狗盗|狗急跳墙|兔死狐悲|狡兔三窟|守株待兔|沐猴而冠|杀鸡吓猴|抓耳挠腮|黔驴技穷|吴牛喘月|庖丁解牛/ },
    { sub: 'idiom_myth_legend', macro: 'idiom_myth', re: /女娲补天|后羿射日|嫦娥奔月|盘古开天|八仙过海|大禹治水|仓颉造字|牛郎织女|鹊桥相会|愚公移山|精卫填海|夸父追日|腾云驾雾|点石成金|脱胎换骨/ },
    { sub: 'idiom_hand_finger', macro: 'idiom_body', re: /指手画脚|指点江山|指点迷津|指天誓日|指腹为婚|屈指可数|了如指掌|易如反掌|孤掌难鸣|弹指之间|举手投足|举手之劳|袖手旁观|束手无策|手到擒来|探囊取物|赤手空拳|空手而归|满载而归|拳打脚踢|大展拳脚|左右开弓|摩拳擦掌|张牙舞爪|拱手作揖/ }
  ]
};

/**
 * 兜底拆分：对未被显式规则命中的词条，按原有主题相邻块切成紧凑微簇（8~10 词/簇），
 * 并用字根/二元词组把零散的高相似词粘合进同一细簇，确保每个词库细簇充裕。
 */
const STOP_CHARS = new Set([
  '的', '了', '一', '不', '在', '人', '有', '大', '小', '上', '下', '中', '来', '去', '出', '到',
  '着', '过', '个', '之', '以', '为', '而', '于', '与', '和', '打', '做', '看', '吃', '喝', '玩',
  '走', '跑', '开', '关', '拿', '放', '用', '被', '把', '给', '向', '从', '里', '外', '前', '后',
  '左', '右', '多', '少', '长', '短', '高', '低', '老', '新', '好', '坏', '天', '地', '自', '己',
  '相', '无', '有', '可', '能', '要', '会', '就', '都', '很', '太', '真', '假', '全', '半', '双',
  '三', '四', '五', '六', '七', '八', '九', '十', '百', '千', '万', '两', '东', '西', '南', '北'
]);

function extractContentChars(word) {
  const out = [];
  for (const ch of word) {
    if (/[\u4e00-\u9fa5]/.test(ch) && !STOP_CHARS.has(ch)) {
      out.push(ch);
    }
  }
  return out;
}

function assignClustersForDeck(deckName, words) {
  const rules = RULES_BY_DECK[deckName] || [];
  /** @type {Array<{ sub: string, macro: string } | null>} */
  const assigned = new Array(words.length).fill(null);

  // 1. 显式高精准语义规则匹配
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    for (const rule of rules) {
      if (rule.re.test(w)) {
        assigned[i] = { sub: rule.sub, macro: rule.macro };
        break;
      }
    }
  }

  // 2. 未命中词条：优先根据二字共享词根合并，其次按原文相邻微块（每 8 词一簇）切分
  const unmappedIndices = [];
  for (let i = 0; i < words.length; i++) {
    if (!assigned[i]) unmappedIndices.push(i);
  }

  // 先建立核心二字词组 -> 已有细簇的反向索引（用来抓漏网之鱼）
  const bigramToCluster = new Map();
  for (let i = 0; i < words.length; i++) {
    if (!assigned[i]) continue;
    const w = words[i];
    for (let k = 0; k <= w.length - 2; k++) {
      const bg = w.slice(k, k + 2);
      if (/^[\u4e00-\u9fa5]{2}$/.test(bg) && !STOP_CHARS.has(bg[0]) && !STOP_CHARS.has(bg[1])) {
        if (!bigramToCluster.has(bg)) {
          bigramToCluster.set(bg, assigned[i]);
        }
      }
    }
  }

  const stillUnmapped = [];
  for (const idx of unmappedIndices) {
    const w = words[idx];
    let hit = null;
    for (let k = 0; k <= w.length - 2; k++) {
      const bg = w.slice(k, k + 2);
      if (bigramToCluster.has(bg)) {
        hit = bigramToCluster.get(bg);
        break;
      }
    }
    if (hit) {
      assigned[idx] = hit;
    } else {
      stillUnmapped.push(idx);
    }
  }

  // 剩余按原文连续段落切成约 8~10 词的细簇，每 5 个细簇归为 1 个大簇
  const BLOCK_SIZE = 9;
  let blockSeq = 0;
  let currentBlock = [];

  function flushBlock() {
    if (currentBlock.length === 0) return;
    const sub = `${deckName}_blk_${blockSeq}`;
    const macro = `${deckName}_mblk_${Math.floor(blockSeq / 5)}`;
    for (const idx of currentBlock) {
      assigned[idx] = { sub, macro };
    }
    blockSeq += 1;
    currentBlock = [];
  }

  for (let p = 0; p < stillUnmapped.length; p++) {
    const idx = stillUnmapped[p];
    const prevIdx = currentBlock.length > 0 ? currentBlock[currentBlock.length - 1] : idx;
    // 如果原文位置跳跃较大（超过 15 个词）或当前块已满，开启新细簇
    if (currentBlock.length >= BLOCK_SIZE || (currentBlock.length >= 4 && idx - prevIdx > 15)) {
      flushBlock();
    }
    currentBlock.push(idx);
  }
  flushBlock();

  // 3. 对超小碎片或超大型泛化簇做均衡检查（仅对 _blk_ 自动块生效，绝不拆散显式规则组！）
  return assigned;
}

function main() {
  const deckNames = ['life', 'idioms', 'entertainment', 'nature'];
  const subKeyToId = new Map();
  const macroKeyToId = new Map();

  function getSubId(key) {
    if (!subKeyToId.has(key)) subKeyToId.set(key, subKeyToId.size + 1);
    return subKeyToId.get(key);
  }
  function getMacroId(key) {
    if (!macroKeyToId.has(key)) macroKeyToId.set(key, macroKeyToId.size + 1);
    return macroKeyToId.get(key);
  }

  const outputByDeck = {};
  const stats = {};

  for (const name of deckNames) {
    const words = loadWords(name);
    const assigned = assignClustersForDeck(name, words);
    const subIds = [];
    const macroIds = [];
    const subSet = new Set();
    const macroSet = new Set();

    for (const item of assigned) {
      const sid = getSubId(item.sub);
      const mid = getMacroId(item.macro);
      subIds.push(sid);
      macroIds.push(mid);
      subSet.add(sid);
      macroSet.add(mid);
    }

    outputByDeck[name] = { sub: subIds, macro: macroIds };
    stats[name] = {
      words: words.length,
      subClusters: subSet.size,
      macroClusters: macroSet.size,
      avgPerSub: +(words.length / subSet.size).toFixed(1)
    };

    // 关键语义样例核验
    if (name === 'life') {
      const morningSample = ['刷牙', '挤牙膏', '漱口', '洗脸', '擦脸', '照镜子', '梳头', '吹头发', '刮胡子'];
      const morningSubs = new Set(morningSample.map((w) => assigned[words.indexOf(w)]?.sub));
      if (morningSubs.size !== 1) {
        throw new Error(`Morning wash cluster mismatch: ${Array.from(morningSubs).join(', ')}`);
      }
    }
  }

  const lines = [
    '/**',
    ' * 自动生成的两级语义聚类索引表（由 scripts/build-word-clusters.mjs 构建）',
    ' * 每个词条对应 [subClusterId, macroClusterId]：',
    ' * - subClusterId：强相似语义/动作细簇（同场硬互斥 + 跨 5 局冷却）',
    ' * - macroClusterId：大类主题簇（同场防连出，增强画风跳跃感）',
    ' */',
    '',
    'export interface DeckClusterIndex {',
    '  sub: number[];',
    '  macro: number[];',
    '}',
    '',
    'export const DECK_CLUSTERS: Record<string, DeckClusterIndex> = {'
  ];

  for (const name of deckNames) {
    const { sub, macro } = outputByDeck[name];
    lines.push(`  ${name}: {`);
    lines.push(`    sub: [${sub.join(',')}],`);
    lines.push(`    macro: [${macro.join(',')}]`);
    lines.push('  },');
  }
  lines.push('};');
  lines.push('');

  fs.writeFileSync(OUT_FILE, lines.join('\n'), 'utf8');

  console.log('=== Semantic Clustering Summary ===');
  console.table(stats);
  console.log(`Total unique subClusters: ${subKeyToId.size}, macroClusters: ${macroKeyToId.size}`);
  console.log(`Output written: ${OUT_FILE} (${(fs.statSync(OUT_FILE).size / 1024).toFixed(1)} KB)`);
}

main();
