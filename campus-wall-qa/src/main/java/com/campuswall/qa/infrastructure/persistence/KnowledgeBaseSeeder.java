package com.campuswall.qa.infrastructure.persistence;

import com.campuswall.qa.domain.model.Chunk;

import java.util.ArrayList;
import java.util.List;

/**
 * 知识库种子数据（BR-07 数据最小集 / 冒烟演示）。
 * <p>零第三方依赖实现：预置校园常见问答对，供检索召回与引用标注使用。
 * 生产环境由 KnowledgeIndexService 从校园墙帖子 / 公告增量构建。</p>
 */
public final class KnowledgeBaseSeeder {

    private KnowledgeBaseSeeder() {
    }

    /** 校园常见问答（标题 + 正文 + 来源链接）。 */
    private static final String[][] SEED = {
            {
                "图书馆开放时间",
                "图书馆周一至周日开放时间为 8:00-22:00，周五下午闭馆整理至 14:00，节假日开放时间另行通知。",
                "https://campus-wall.example.com/p/1001"
            },
            {
                "图书馆借阅规则",
                "本科生每人最多借阅 10 本书，借期 30 天，可续借一次 15 天；逾期每天罚款 0.1 元。",
                "https://campus-wall.example.com/p/1002"
            },
            {
                "食堂营业时间",
                "第一食堂早餐 6:30-9:00，午餐 11:00-13:30，晚餐 17:00-19:30；第二食堂延长至 21:00。",
                "https://campus-wall.example.com/p/1003"
            },
            {
                "校园卡补办",
                "校园卡丢失后请立即在一卡通 App 挂失，携带学生证到一卡通服务中心（行政楼 105）补办，工本费 20 元。",
                "https://campus-wall.example.com/p/1004"
            },
            {
                "宿舍管理规定",
                "宿舍周日至周四 23:00 熄灯关门，周五周六 23:30；禁止使用大功率电器，访客需在宿管处登记。",
                "https://campus-wall.example.com/p/1005"
            },
            {
                "校医院就诊",
                "校医院 24 小时接诊，普通门诊 8:00-17:30，急诊全天候；凭校园卡挂号费 1 元，医药费按学校规定报销。",
                "https://campus-wall.example.com/p/1006"
            },
            {
                "体育馆预约",
                "体育馆羽毛球馆、篮球场可通过体育部公众号提前 3 天预约，每人每天最多预约 2 小时。",
                "https://campus-wall.example.com/p/1007"
            },
            {
                "选课时间安排",
                "每学期第 15-16 周开放下学期选课，新生入学教育后开放首次选课；选课结果可在教务系统查询。",
                "https://campus-wall.example.com/p/1008"
            },
            {
                "奖学金评定",
                "国家奖学金 8000 元/年，按综合测评排名前 1% 评定；校级奖学金分三等，分别为 3000、2000、1000 元。",
                "https://campus-wall.example.com/p/1009"
            },
            {
                "校园网接入",
                "校园网账号为学号，初始密码为身份证后六位；学生宿舍宽带每月 30 元，教学楼和图书馆 WiFi 免费。",
                "https://campus-wall.example.com/p/1010"
            }
    };

    /** 生成种子切片列表（docId 从 1001 起）。 */
    public static List<Chunk> seed() {
        List<Chunk> chunks = new ArrayList<>(SEED.length);
        for (int i = 0; i < SEED.length; i++) {
            String docId = String.valueOf(1001 + i);
            Chunk chunk = new Chunk("c-" + docId, docId, SEED[i][1], 0f);
            chunk.setTitle(SEED[i][0]);
            chunk.setSourceType("KNOWLEDGE");
            chunk.setSourceUrl(SEED[i][2]);
            chunks.add(chunk);
        }
        return chunks;
    }
}
